"""Measure selective and full recomputation on identical local fixture inputs."""

from collections.abc import Callable
from dataclasses import dataclass, replace
from functools import partial
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

from synapse import Engine

from .demo import build_event, record_mug_stock, remove_volunteer
from .logistics import FIXTURE_SUPPLIES, record_inventory
from .venues import FIXTURE_BACKUPS, record_backups
from .store import EventStore


def cancel_primary_venue(engine: Engine) -> None:
    engine.record_fact("venue_available", "event", False, "venue notice")


def cancel_backup_venue(engine: Engine) -> None:
    record_backups(engine, tuple(replace(venue, available=False) if venue.id == "community-hall" else venue
                                for venue in FIXTURE_BACKUPS), "venue notice")


def cancel_setup_volunteer(engine: Engine) -> None:
    duties = engine.plan().decisions["schedule"].result["duties"]
    remove_volunteer(engine, duties[0]["volunteer_id"], "volunteer notice")


def mark_supplies_unavailable(engine: Engine, *supply_ids: str) -> None:
    record_inventory(engine, tuple(replace(supply, available=False) if supply.id in supply_ids else supply
                                   for supply in FIXTURE_SUPPLIES), "supplier notice")


def _recover(engine: Engine) -> dict:
    previous = engine.plan().decisions
    start = perf_counter()
    try:
        run = engine.run()
    except ValueError as error:
        elapsed_ms = round((perf_counter() - start) * 1000, 3)
        return {"published": False, "elapsed_ms": elapsed_ms, "failure_reason": str(error),
                "prior_plan_preserved": bool(previous) and engine.plan().decisions == previous}
    elapsed_ms = round((perf_counter() - start) * 1000, 3)
    return {
        "published": True, "elapsed_ms": elapsed_ms,
        "executed": len(run.executed), "preserved": len(run.reused), "revalidated": len(run.revalidated),
        "executed_tasks": run.executed, "preserved_tasks": run.reused, "revalidated_tasks": run.revalidated,
        "outputs": {key: decision.result for key, decision in engine.plan().decisions.items()},
    }


@dataclass(frozen=True)
class Scenario:
    title: str
    update: Callable[[Engine], object]
    setup: tuple[Callable[[Engine], object], ...] = ()
    expected_tasks: tuple[str, ...] = ()


def _compare(name: str, scenario: Scenario) -> dict:
    selective = build_event()
    selective.run()
    for update in scenario.setup:
        update(selective)
        selective.run()
    scenario.update(selective)
    full = build_event(state=replace(selective.checkpoint(), decisions={}))
    recovery = _recover(selective)
    baseline = _recover(full)
    recovered_outputs = recovery.pop("outputs", None)
    baseline_outputs = baseline.pop("outputs", None)
    equivalent = (recovery["published"] == baseline["published"]
                  and recovered_outputs == baseline_outputs)
    expected = set(scenario.expected_tasks)
    executed = set(recovery.get("executed_tasks", ())) | set(recovery.get("revalidated_tasks", ()))
    impact = ({"expected_tasks": sorted(expected), "recall": len(expected & executed) / len(expected),
               "unnecessary_executions": sorted(set(recovery["executed_tasks"]) - expected)}
              if expected and recovery["published"] else None)
    return {"scenario": name, "title": scenario.title, "equivalent": equivalent, "impact": impact,
            "selective": recovery, "full_recompute": baseline}


def _publication_checks() -> list[dict]:
    with TemporaryDirectory() as directory:
        store = EventStore(Path(directory) / "checks.sqlite3")
        owner = "evaluation"
        a, b = [store.create_event(owner, name, 120, 20, 50_000, event_date="2030-01-01")["id"]
                for name in ("First booking", "Competing booking")]
        first, second = [store.start_plan(owner, event)["job_id"] for event in (a, b)]
        leases = [store.claim(), store.claim()]
        for lease in leases:
            engine = build_event(state=lease.state)
            store.complete(lease, engine, engine.run())
        first_result, second_result = [store.run(owner, run) for run in (first, second)]

        cancelled_event = store.create_event(owner, "Cancelled plan", 120, 20, 50_000)["id"]
        cancelled = store.start_plan(owner, cancelled_event)["job_id"]
        lease = store.claim()
        engine = build_event(state=lease.state)
        result = engine.run()
        store.cancel_run(owner, cancelled)
        blocked = not store.complete(lease, engine, result)
        return [
            {"scenario": "shared_booking_race", "title": "Overlapping shared booking",
             "passed": first_result["status"] == "succeeded" and second_result["status"] == "failed"
             and store.event(owner, b)["published_revision"] is None,
             "detail": second_result["error"] or "The competing job recorded no conflict."},
            {"scenario": "cancelled_worker", "title": "Cancelled worker publication",
             "passed": blocked and store.run(owner, cancelled)["status"] == "cancelled"
             and store.event(owner, cancelled_event)["published_revision"] is None,
             "detail": "Cancelled worker could not publish." if blocked else "Cancelled worker published."},
        ]


def evaluate() -> dict:
    def lose_caterer(engine: Engine) -> None:
        mark_supplies_unavailable(engine, "campus-catering")

    def lose_projector(engine: Engine) -> None:
        mark_supplies_unavailable(engine, "campus-catering", "projector-a")

    def exclude_gifts(engine: Engine, *skus: str) -> None:
        roster = engine.fact_history("recipients")[-1].value
        roster[0]["excluded_skus"] = list(skus)
        engine.record_fact("recipients", "event", roster, "recipient preferences")

    scenarios = {
        "stock_shortfall": Scenario("Mug stock drops from 20 to 15", partial(record_mug_stock, quantity=15),
                                    expected_tasks=("allocation", "budget", "fulfilment")),
        "venue_cancellation": Scenario("Venue cancellation", cancel_primary_venue,
                                       expected_tasks=("venue", "schedule", "budget")),
        "volunteer_cancellation": Scenario("Volunteer cancellation", cancel_setup_volunteer,
                                           expected_tasks=("allocation", "schedule", "budget", "fulfilment")),
        "caterer_unavailable": Scenario("Caterer unavailable", lose_caterer, expected_tasks=("schedule", "budget")),
        "projector_unavailable": Scenario("Check-in projector unavailable", lose_projector, (lose_caterer,),
                                          ("schedule", "budget")),
        "compatible_alternative": Scenario("Recipient needs a substitute", lambda engine: exclude_gifts(engine, "mug")),
        "infeasible_matching": Scenario("No compatible gift for a recipient",
                                        lambda engine: exclude_gifts(engine, "mug", "notebook", "bottle")),
        "no_venue_fits": Scenario("No venue fits", cancel_backup_venue, (cancel_primary_venue,)),
        "overlapping_equipment_conflict": Scenario(
            "Overlapping equipment conflict",
            lambda engine: mark_supplies_unavailable(engine, "campus-catering", "projector-a", "projector-c"),
            (lose_caterer, lose_projector),
        ),
        "harmless_stock_increase": Scenario("Mug stock increases to 25", partial(record_mug_stock, quantity=25)),
        "unrelated_evidence": Scenario(
            "Unrelated evidence", lambda engine: engine.record_fact("lot", "parking", 12, "venue notice"),
        ),
        "insufficient_inventory": Scenario("Insufficient inventory", partial(record_mug_stock, quantity=0)),
        "impossible_budget": Scenario(
            "Impossible budget", lambda engine: engine.record_fact("budget_limit", "event", 42_000, "organiser"),
        ),
        "missed_pickup_deadline": Scenario(
            "Missed gift pickup deadline",
            lambda engine: engine.record_fact("gift_ready_times", "event", {"mug": "18:00"}, "vendor notice"),
        ),
    }
    results = [_compare(name, scenario) for name, scenario in scenarios.items()]
    return {"provider": "local deterministic", "timing_scope": "One engine run per strategy, excluding fixture setup",
            "results": results, "publication_checks": _publication_checks()}


def main() -> None:
    report = evaluate()
    print(json.dumps(report, indent=2))
    if any(not row["equivalent"] for row in report["results"]) or any(
        not check["passed"] for check in report["publication_checks"]
    ):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
