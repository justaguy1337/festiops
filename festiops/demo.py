"""Replay a GiftChain stock disruption locally or with Bedrock and Strands."""

import argparse
from hashlib import sha256
import json
import os
from dataclasses import asdict, replace

import networkx as nx

from synapse import Agent, Context, Engine, Relation, Task
from synapse.models import EngineState, JsonValue
from synapse.planner import bind_workflow

from .giftchain import LOCAL_ALLOCATION_FACTS, SemanticAllocator, allocate_locally, assign_recipients, preserve_allocation
from .logistics import BASE_LOGISTICS_COST, FIXTURE_SUPPLIES, LOGISTICS_ENTITY, record_inventory, schedule_logistics
from .venues import (
    FIXTURE_BACKUPS, ORIGINAL_VENUE_COST, VENUE_OPTIONS_ENTITY, PlanConstraintError, record_backups, select_venue,
)


def budget(context: Context) -> JsonValue:
    gifts = context.decisions["allocation"].result
    gift_cost = sum(item["quantity"] * item["unit_price"] for item in gifts)
    venue = context.decisions["venue"].result
    venue_cost = venue["cost_inr"] if isinstance(venue, dict) else ORIGINAL_VENUE_COST
    logistics_cost = context.decisions["schedule"].result["logistics"]["cost_inr"]
    # The original operating estimate already includes the default venue, vendor and equipment.
    total = (gift_cost + context.facts["event_cost"].value + venue_cost - ORIGINAL_VENUE_COST
             + logistics_cost - BASE_LOGISTICS_COST)
    limit = context.facts["budget_limit"].value
    if total > limit:
        raise PlanConstraintError(f"Event exceeds budget by INR {total - limit}")
    return {"gift_cost_inr": gift_cost, "total_inr": total, "remaining_inr": limit - total}


def fulfil(context: Context) -> JsonValue:
    return {
        "pickup": context.facts["pickup_slot"].value,
        "items": context.decisions["allocation"].result,
        "assignments": assign_recipients(context),
    }


def schedule(context: Context) -> JsonValue:
    venue = context.decisions["venue"].result
    volunteer_ids = [recipient["id"] for recipient in context.facts["recipients"].value]
    duties = []
    for duty in ("Setup", "Welcome desk", "Gift pickup"):
        # Stable rankings preserve each duty's owner unless that volunteer leaves.
        volunteer_id = max(
            volunteer_ids, default=None,
            key=lambda candidate: sha256(f"{duty}\0{candidate}".encode()).digest(),
        )
        duties.append({"duty": duty, "volunteer_id": volunteer_id})
    return {"venue": venue["name"] if isinstance(venue, dict) else venue,
            "start": context.facts["start"].value, "duties": duties, "logistics": schedule_logistics(context)}


def guest_brief(context: Context) -> JsonValue:
    return {"schedule": context.decisions["schedule"].result,
            "pickup": context.decisions["fulfilment"].result["pickup"], "status": "draft"}


def event_tasks(allocation_facts: tuple[str, ...]) -> tuple[Task, ...]:
    return (
        Task("venue", "select_venue", required_facts=("venue", "venue_available", "venue_capacity", "attendees", "start"),
             entities=(VENUE_OPTIONS_ENTITY,), allowed_agents=frozenset({"venue_planner"})),
        Task("schedule", "schedule", depends_on=("venue",), required_facts=("start", "recipients", "attendees"),
             entities=(LOGISTICS_ENTITY,), allowed_agents=frozenset({"schedule_planner"})),
        Task("allocation", "allocate", required_facts=allocation_facts,
             entities=("gift_catalog",), relation_kinds=frozenset({"CARRIES"}), hops=1,
             allowed_agents=frozenset({"gift_allocator", "bedrock_gift_allocator"})),
        Task("budget", "budget", depends_on=("allocation", "venue", "schedule"),
             required_facts=("event_cost", "budget_limit"), allowed_agents=frozenset({"budget_validator"})),
        Task("fulfilment", "fulfil", depends_on=("allocation",),
             required_facts=("pickup_slot", "gift_pickup_time", "start", "gift_ready_times", "recipients"),
             allowed_agents=frozenset({"fulfilment_planner"})),
        Task("guest_brief", "draft_guest_brief", depends_on=("schedule", "fulfilment", "budget"),
             allowed_agents=frozenset({"guest_brief_writer"})),
    )


REQUIRED_TASKS = frozenset({"venue", "schedule", "allocation", "budget", "fulfilment"})


def bind_event_workflow(
    templates: tuple[Task, ...], workflow: dict[str, tuple[str, ...]], *, published: bool,
) -> tuple[Task, ...]:
    if published and "budget" in workflow:
        budget_dependencies = next(task.depends_on for task in templates if task.id == "budget")
        # Preserve selected tasks and optional ordering from older published workflows.
        workflow = {**workflow, "budget": tuple(dict.fromkeys((*workflow["budget"], *budget_dependencies)))}
        graph = nx.DiGraph((dependency, key) for key, deps in workflow.items() for dependency in deps)
        if not nx.is_directed_acyclic_graph(graph):
            workflow = {task.id: task.depends_on for task in templates if task.id in workflow}
    return bind_workflow(templates, REQUIRED_TASKS, workflow)


def event_agents(semantic_allocator: SemanticAllocator | None = None) -> tuple[Agent, ...]:
    allocator = Agent("gift_allocator", frozenset({"allocate"}), allocate_locally, preserve=preserve_allocation)
    if semantic_allocator is not None:
        allocator = Agent("bedrock_gift_allocator", frozenset({"allocate"}), semantic_allocator,
                          preserve=preserve_allocation)
    return (
        Agent("venue_planner", frozenset({"select_venue"}), select_venue),
        Agent("schedule_planner", frozenset({"schedule"}), schedule),
        allocator,
        Agent("budget_validator", frozenset({"budget"}), budget),
        Agent("fulfilment_planner", frozenset({"fulfil"}), fulfil),
        Agent("guest_brief_writer", frozenset({"draft_guest_brief"}), guest_brief),
    )


def build_event(
    semantic_allocator: SemanticAllocator | None = None, *, state: EngineState | None = None,
    volunteer_count: int = 20, budget_limit: int = 50_000, attendees: int = 120,
    recipients: list[dict[str, JsonValue]] | None = None,
    goal: str | None = None,
    max_workers: int = 1,
) -> Engine:
    allocation_facts = LOCAL_ALLOCATION_FACTS if semantic_allocator is None else semantic_allocator.required_facts
    templates = event_tasks(allocation_facts)
    if state is not None and state.workflow is not None:
        tasks = bind_event_workflow(templates, state.workflow, published=bool(state.decisions))
        state = replace(state, workflow={task.id: task.depends_on for task in tasks})
    else:
        tasks = tuple(task for task in templates if task.id in REQUIRED_TASKS)
    engine = Engine(
        tasks=tasks,
        agents=event_agents(semantic_allocator),
        relations=(
            Relation("gift_catalog", "CARRIES", "mug"),
            Relation("gift_catalog", "CARRIES", "notebook"),
            Relation("gift_catalog", "CARRIES", "bottle"),
            Relation("gift_catalog", "DISPLAY_SAMPLE", "journal"),
        ),
        state=state,
        max_workers=max_workers,
    )
    if state is not None:
        return engine
    engine.record_fact("venue", "event", "College auditorium", "venue confirmation")
    engine.record_fact("venue_available", "event", True, "venue confirmation")
    engine.record_fact("venue_capacity", "event", 150, "venue confirmation")
    record_backups(engine, FIXTURE_BACKUPS, "local venue directory")
    record_inventory(engine, FIXTURE_SUPPLIES, "local supplier directory")
    engine.record_fact("attendees", "event", attendees, "organiser brief")
    if goal is not None:
        engine.record_fact("organiser_goal", "event", goal, "organiser brief")
    engine.record_fact("start", "event", "18:00", "organiser brief")
    engine.record_fact("volunteer_count", "event", volunteer_count, "organiser brief")
    if recipients is None:
        recipients = [{"id": f"volunteer-{index:03}"} for index in range(1, volunteer_count + 1)]
        source = "synthetic volunteer roster"
    else:
        source = "organiser roster"
    engine.record_fact("recipients", "event", recipients, source)
    engine.record_fact("preferred_gift", "event", "mug", "organiser brief")
    engine.record_fact("gift_preferences", "event",
                       "Useful keepsakes for college volunteers who like journaling and stationery.",
                       "organiser brief")
    engine.record_fact("budget_limit", "event", budget_limit, "organiser brief")
    engine.record_fact("event_cost", "event", 40_000, "event cost estimate")
    engine.record_fact("pickup_slot", "event", "17:00 at the welcome desk", "organiser brief")
    engine.record_fact("gift_pickup_time", "event", "17:00", "organiser brief")
    engine.record_fact("gift_ready_times", "event", {"mug": "16:00", "notebook": "16:30", "bottle": "16:45"},
                       "vendor delivery windows")
    record_mug_stock(engine, 20)
    engine.record_fact("catalog/notebook", "notebook", {
        "sku": "notebook", "in_stock": 10, "unit_price": 300,
        "description": "A reusable hardcover notebook for journaling, class notes and stationery lovers.",
    }, "vendor catalog")
    engine.record_fact("catalog/bottle", "bottle", {
        "sku": "bottle", "in_stock": 8, "unit_price": 350,
        "description": "An insulated water bottle for workouts and outdoor activities.",
    }, "vendor catalog")
    engine.record_fact("catalog/journal", "journal", {
        "sku": "journal", "in_stock": 30, "unit_price": 200,
        "description": "A display sample of a daily wellness journal for students.",
    }, "supplier showroom")
    return engine


def record_mug_stock(engine: Engine, quantity: int) -> None:
    engine.record_fact("catalog/mug", "mug", {
        "sku": "mug", "in_stock": quantity, "unit_price": 250,
        "description": "A ceramic mug printed with the event logo.",
    }, "vendor stock feed")


def remove_volunteer(engine: Engine, volunteer_id: str, source: str) -> bool:
    current = engine.fact_history("recipients")[-1]
    remaining = [recipient for recipient in current.value if recipient["id"] != volunteer_id]
    if len(remaining) == len(current.value):
        return False
    engine.record_fact("recipients", current.entity, remaining, source)
    engine.record_fact("volunteer_count", "event", len(remaining), source)
    return True


def resize_roster(engine: Engine, count: int, source: str) -> bool:
    """Grow the roster with new synthetic volunteers or shrink it from the end; False if already that size."""
    current = engine.fact_history("recipients")[-1]
    roster = list(current.value)
    if count == len(roster):
        return False
    if count < len(roster):
        roster = roster[:count]
    else:
        taken = {recipient["id"] for recipient in roster}
        number = 0
        while len(roster) < count:
            number += 1
            if f"volunteer-{number:03}" not in taken:
                roster.append({"id": f"volunteer-{number:03}"})
    engine.record_fact("recipients", current.entity, roster, source)
    engine.record_fact("volunteer_count", "event", count, source)
    return True


def connect_bedrock():
    from synapse.bedrock import BedrockBackend

    model_id = os.getenv("BEDROCK_MODEL_ID")
    region = os.getenv("AWS_REGION") or os.getenv("AWS_DEFAULT_REGION")
    if not model_id or not region:
        raise ValueError("--bedrock requires BEDROCK_MODEL_ID and AWS_REGION or AWS_DEFAULT_REGION")
    try:
        backend = BedrockBackend.connect(model_id=model_id, region=region)
    except ModuleNotFoundError as error:
        if error.name not in {"boto3", "botocore", "strands"}:
            raise
        raise ValueError('Install AWS dependencies with python -m pip install -e ".[bedrock]"') from error
    return backend


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bedrock", action="store_true", help="Use Bedrock for embeddings and gift proposals")
    args = parser.parse_args()
    try:
        backend = connect_bedrock() if args.bedrock else None
    except ValueError as error:
        parser.error(str(error))

    engine = build_event(SemanticAllocator(backend.embed, backend.propose) if backend else None)
    initial = engine.run()
    record_mug_stock(engine, 15)
    try:
        repair = engine.run()
    except Exception as error:
        if backend is None:
            raise
        from botocore.exceptions import ClientError

        if (not isinstance(error, ClientError) or error.operation_name != "InvokeModel"
                or error.response.get("Error", {}).get("Code") != "ThrottlingException"):
            raise
        region = os.getenv("AWS_REGION") or os.getenv("AWS_DEFAULT_REGION")
        request_id = error.response.get("ResponseMetadata", {}).get("RequestId", "unavailable")
        parser.exit(1, (
            f"Bedrock throttled the Titan Text Embeddings V2 request in {region} after SDK retries.\n"
            "Check the applied Amazon Bedrock requests-per-minute quota for Titan Text Embeddings V2.\n"
            f"AWS request ID: {request_id}\n"
            "Run python -m festiops.demo for the deterministic local demo.\n"
        ))
    allocation = engine.decision_history("allocation")[-1]
    print(json.dumps({
        "initial": asdict(initial),
        "repair": asdict(repair),
        "allocation": allocation.result,
        "allocation_agent": allocation.contract.agent_id,
        "allocation_fact_versions": dict(allocation.contract.fact_versions),
        "budget": engine.decision_history("budget")[-1].result,
    }, indent=2))


if __name__ == "__main__":
    main()
