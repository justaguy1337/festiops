"""Loopback-only local API for the FestiOps event workflow."""

from dataclasses import asdict
from datetime import date
import os
from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from .demo import build_event, event_agents
from .evaluate import evaluate
from .giftchain import Recipient
from .registry import registry, task_batches
from .store import Conflict, EventStore, NotFound
from .logistics import Supply
from .venues import Venue
from .documents import extract_document

LOCAL_OWNER = "local-organiser"
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
EventDate = Annotated[str, StringConstraints(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
Clock = Annotated[str, StringConstraints(pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")]


class EventInput(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    name: Name
    attendees: int = Field(ge=1)
    volunteer_count: int = Field(ge=0, le=120)
    budget_inr: int = Field(ge=0)
    recipients: list[Recipient] | None = Field(default=None, max_length=120)
    goal: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1400)] | None = None
    event_date: EventDate | None = None
    template: Literal["festival", "conference", "workshop", "cultural"] = "festival"

    @model_validator(mode="after")
    def validate_size(self):
        if self.event_date is not None:
            date.fromisoformat(self.event_date)
        if self.volunteer_count > self.attendees:
            raise ValueError("Volunteer count exceeds event size")
        if self.recipients is not None and (
            len(self.recipients) != self.volunteer_count
            or len({recipient.id for recipient in self.recipients}) != self.volunteer_count
        ):
            raise ValueError("The roster must have one unique recipient per volunteer")
        return self


class StockUpdate(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    update_id: Name
    entity_id: Name
    fact_id: Name
    expected_version: int = Field(ge=1)
    new_value: int = Field(ge=0)
    source: Name

    @model_validator(mode="after")
    def validate_catalog_identity(self):
        if self.fact_id != f"catalog/{self.entity_id}":
            raise ValueError("fact_id must identify the supplied catalog entity")
        return self


class PriceEdit(BaseModel):
    update_id: Name
    fact_id: Name
    expected_version: int = Field(ge=1)
    unit_price: int = Field(ge=0)
    source: Name


class RecipientEdit(BaseModel):
    update_id: Name
    expected_revision: int = Field(ge=1)
    recipient: Recipient
    source: Name


class VenueCancellation(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    update_id: Name
    venue_id: Name
    expected_revision: int = Field(ge=1)
    source: Name


class VolunteerCancellation(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    update_id: Name
    volunteer_id: str = Field(min_length=1)
    expected_revision: int = Field(ge=1)
    source: Name


class SupplyDisruption(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    update_id: Name
    supply_id: Name
    expected_revision: int = Field(ge=1)
    source: Name


class SlotEdit(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    update_id: Name
    activity: Name
    start: Clock
    end: Clock
    expected_revision: int = Field(ge=1)
    source: Name


class EventRename(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    name: Name


class DetailEdit(BaseModel):
    """`event_date: null` clears the date; leaving the field out keeps it."""
    model_config = ConfigDict(strict=True, extra="forbid")

    update_id: Name
    expected_revision: int = Field(ge=1)
    source: Name
    volunteer_count: int | None = Field(default=None, ge=0, le=120)
    event_date: EventDate | None = None

    @model_validator(mode="after")
    def validate_change(self):
        if self.event_date is not None:
            date.fromisoformat(self.event_date)
        if self.volunteer_count is None and "event_date" not in self.model_fields_set:
            raise ValueError("Give a volunteer count or an event date to change")
        return self


class PlanningEdit(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    update_id: Name
    expected_revision: int = Field(ge=1)
    source: Name
    start: Clock | None = None
    budget_inr: int | None = Field(default=None, ge=0)
    attendees: int | None = Field(default=None, ge=1)


class ResourceEdit(BaseModel):
    update_id: Name
    expected_revision: int = Field(ge=1)
    source: Name
    id: Name
    name: Name
    kind: Literal["venue", "catering", "projector", "table"]
    cost_inr: int = Field(ge=0)
    capacity: int = Field(ge=1)
    available: bool = True
    shared: bool = False
    quantity: int = Field(default=1, ge=1, le=20)
    opens_at: int = Field(default=960, ge=0, le=1440)
    closes_at: int = Field(default=1320, ge=0, le=1440)

    @model_validator(mode="after")
    def validate_window(self):
        if self.opens_at >= self.closes_at:
            raise ValueError("Closing time must follow opening time")
        return self


class DocumentInput(BaseModel):
    name: Name
    content: str = Field(max_length=2_700_000)


class DocumentAccept(DocumentInput):
    expected_revision: int = Field(ge=1)
    update_id: Name
    observation: int = Field(ge=0)


class ActionInput(BaseModel):
    action_id: Name
    revision: int = Field(ge=1)
    kind: Literal["booking_request", "booking_cancellation", "notification"]
    message: Name


def database_path() -> Path:
    return Path(os.getenv("FESTIOPS_DB", ".festivia/events.sqlite3"))


def create_app(path: Path | None = None) -> FastAPI:
    store = EventStore(path if path is not None else database_path())
    app = FastAPI(title="FestiOps Local API")

    @app.exception_handler(NotFound)
    async def not_found(_request: Request, error: NotFound):
        return JSONResponse({"detail": str(error)}, status_code=status.HTTP_404_NOT_FOUND)

    @app.exception_handler(Conflict)
    async def conflict(_request: Request, error: Conflict):
        return JSONResponse({"detail": str(error)}, status_code=status.HTTP_409_CONFLICT)

    @app.get("/health")
    def health():
        return {"status": "ok", "mode": "local"}

    @app.get("/ready")
    def ready():
        store.events(LOCAL_OWNER)
        return {"status": "ready", "mode": "local"}

    @app.get("/evaluation")
    def evaluation():
        return evaluate()

    @app.post("/events", status_code=status.HTTP_201_CREATED)
    def create_event(body: EventInput):
        recipients = None if body.recipients is None else [recipient.model_dump() for recipient in body.recipients]
        return store.create_event(
            LOCAL_OWNER, body.name, body.attendees, body.volunteer_count, body.budget_inr, recipients=recipients,
            goal=body.goal, event_date=body.event_date, template=body.template,
        )

    @app.get("/events")
    def list_events():
        return store.events(LOCAL_OWNER)

    @app.get("/events/{event_id}")
    def event_detail(event_id: str):
        return store.event(LOCAL_OWNER, event_id)

    @app.get("/events/{event_id}/inventory")
    def inventory(event_id: str):
        return store.inventory(LOCAL_OWNER, event_id)

    @app.post("/events/{event_id}/inventory", status_code=202)
    def edit_inventory(event_id: str, body: ResourceEdit):
        resource = (Venue(body.id, body.name, body.capacity, body.cost_inr, body.available, body.opens_at, body.closes_at)
                    if body.kind == "venue" else Supply(body.id, body.name, body.kind, body.cost_inr,
                    body.capacity, body.opens_at, body.closes_at, body.available))
        return store.edit_resource(LOCAL_OWNER, event_id, update_id=body.update_id,
                                   expected_revision=body.expected_revision, source=body.source, resource=resource,
                                   shared=body.shared, quantity=body.quantity)

    @app.get("/events/{event_id}/notifications")
    def notifications(event_id: str):
        return store.notifications(LOCAL_OWNER, event_id)

    @app.get("/events/{event_id}/actions")
    def actions(event_id: str):
        return store.actions(LOCAL_OWNER, event_id)

    @app.post("/events/{event_id}/actions")
    def request_action(event_id: str, body: ActionInput):
        return store.request_action(LOCAL_OWNER, event_id, **body.model_dump())

    @app.post("/events/{event_id}/actions/{action_id}/approve", status_code=204)
    def approve_action(event_id: str, action_id: str):
        store.approve_action(LOCAL_OWNER, event_id, action_id)

    @app.post("/events/{event_id}/actions/{action_id}/deliver")
    def deliver_action(event_id: str, action_id: str):
        return {"receipt": store.deliver_action(LOCAL_OWNER, event_id, action_id)}

    @app.post("/events/{event_id}/notifications/{notification_id}/read", status_code=204)
    def read_notification(event_id: str, notification_id: str):
        store.read_notification(LOCAL_OWNER, event_id, notification_id)

    @app.post("/events/{event_id}/documents/preview")
    def preview_document(event_id: str, body: DocumentInput):
        event, engine = store.event_engine(LOCAL_OWNER, event_id)
        try:
            result = extract_document(body.name, body.content)
        except Exception as error:
            raise HTTPException(422, "Unable to parse document: " + type(error).__name__) from error
        for item in result["observations"]:
            key = "budget_limit" if item["field"] == "budget_inr" else item["field"]
            previous = engine.fact_history(key)[-1]
            item["current"] = previous.value
            item["conflict"] = item["value"] != previous.value
        return {**result, "revision": event["revision"]}

    @app.post("/events/{event_id}/documents/accept", status_code=202)
    def accept_document(event_id: str, body: DocumentAccept):
        store.event(LOCAL_OWNER, event_id)
        try:
            result = extract_document(body.name, body.content)
            item = result["observations"][body.observation]
        except Exception as error:
            raise HTTPException(422, "Invalid document observation") from error
        values = {"start": None, "budget_inr": None, "attendees": None}
        values[item["field"]] = item["value"]
        source = f"Document {result['sha256']} {result['name'][:100]} page {item['page'] or 'text'}"
        return store.edit_event_inputs(LOCAL_OWNER, event_id, update_id=body.update_id,
                                      expected_revision=body.expected_revision, source=source, **values)

    @app.patch("/events/{event_id}")
    def rename_event(event_id: str, body: EventRename):
        return store.rename_event(LOCAL_OWNER, event_id, body.name)

    @app.delete("/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
    def delete_event(event_id: str):
        store.delete_event(LOCAL_OWNER, event_id)

    @app.post("/events/{event_id}/detail-edits", status_code=status.HTTP_202_ACCEPTED)
    def edit_details(event_id: str, body: DetailEdit):
        return store.edit_event_details(LOCAL_OWNER, event_id, **body.model_dump(exclude_unset=True))

    @app.post("/events/{event_id}/plan", status_code=status.HTTP_202_ACCEPTED)
    def start_plan(event_id: str):
        return store.start_plan(LOCAL_OWNER, event_id)

    @app.get("/events/{event_id}/plan")
    def read_plan(event_id: str):
        event, engine = store.event_engine(LOCAL_OWNER, event_id)
        plan = engine.plan()
        roster = engine.fact_history("recipients")[-1].value
        return {"event": event, **asdict(plan), "current": event["published_revision"] == event["revision"],
                "volunteer_ids": [recipient["id"] for recipient in roster],
                "planning_inputs": {"start": engine.fact_history("start")[-1].value,
                                    "budget_inr": engine.fact_history("budget_limit")[-1].value}}

    @app.get("/events/{event_id}/graph")
    def graph(event_id: str):
        _, engine = store.event_engine(LOCAL_OWNER, event_id)
        graph = engine.graph()
        return {**graph, "batches": task_batches(graph["tasks"])}

    @app.get("/registry")
    def agent_registry():
        return registry(build_event(), event_agents())

    @app.get("/events/{event_id}/gifts")
    def gifts(event_id: str):
        event, engine = store.event_engine(LOCAL_OWNER, event_id)
        state = engine.checkpoint()
        decisions = engine.plan().decisions
        pickup = engine.fact_history("pickup_slot")[-1].value
        recipients = [Recipient.model_validate(item).model_dump()
                      for item in engine.fact_history("recipients")[-1].value]
        catalog = [history[-1] for key, history in state.facts.items() if key.startswith("catalog/")]
        return {"recipients": recipients, "pickup": pickup, "catalog": catalog,
                "allocation": decisions.get("allocation"), "fulfilment": decisions.get("fulfilment"),
                "current": event["published_revision"] == event["revision"]}

    @app.post("/events/{event_id}/updates", status_code=status.HTTP_202_ACCEPTED)
    def disruption(event_id: str, body: StockUpdate):
        return store.update_stock(LOCAL_OWNER, event_id, **body.model_dump(exclude={"entity_id"}))

    @app.post("/events/{event_id}/gift-prices", status_code=202)
    def edit_price(event_id: str, body: PriceEdit):
        return store.edit_gift_price(LOCAL_OWNER, event_id, **body.model_dump())

    @app.post("/events/{event_id}/recipients", status_code=202)
    def edit_recipient(event_id: str, body: RecipientEdit):
        return store.edit_recipient(LOCAL_OWNER, event_id, update_id=body.update_id,
                                    expected_revision=body.expected_revision, recipient=body.recipient, source=body.source)

    @app.post("/events/{event_id}/venue-cancellations", status_code=status.HTTP_202_ACCEPTED)
    def venue_cancellation(event_id: str, body: VenueCancellation):
        return store.cancel_venue(LOCAL_OWNER, event_id, **body.model_dump())

    @app.post("/events/{event_id}/volunteer-cancellations", status_code=status.HTTP_202_ACCEPTED)
    def volunteer_cancellation(event_id: str, body: VolunteerCancellation):
        return store.cancel_volunteer(LOCAL_OWNER, event_id, **body.model_dump())

    @app.post("/events/{event_id}/supply-disruptions", status_code=status.HTTP_202_ACCEPTED)
    def supply_disruption(event_id: str, body: SupplyDisruption):
        return store.mark_supply_unavailable(LOCAL_OWNER, event_id, **body.model_dump())

    @app.get("/events/{event_id}/runs")
    def run_history(event_id: str):
        return store.run_history(LOCAL_OWNER, event_id)

    @app.post("/events/{event_id}/schedule-edits", status_code=status.HTTP_202_ACCEPTED)
    def edit_schedule(event_id: str, body: SlotEdit):
        return store.edit_slot(LOCAL_OWNER, event_id, **body.model_dump())

    @app.post("/events/{event_id}/planning-edits", status_code=status.HTTP_202_ACCEPTED)
    def edit_planning(event_id: str, body: PlanningEdit):
        return store.edit_event_inputs(LOCAL_OWNER, event_id, **body.model_dump())

    @app.get("/events/{event_id}/runs/{run_id}/evidence/{task}")
    def run_evidence(event_id: str, run_id: str, task: str):
        return store.run_evidence(LOCAL_OWNER, event_id, run_id, task)

    @app.get("/events/{event_id}/run-comparison")
    def run_comparison(event_id: str, before: str, after: str):
        return store.compare_runs(LOCAL_OWNER, event_id, before, after)

    @app.get("/runs/{run_id}")
    def run(run_id: str):
        return store.run(LOCAL_OWNER, run_id)

    @app.get("/runs/{run_id}/trace")
    def trace(run_id: str):
        run = store.run(LOCAL_OWNER, run_id)
        if run["trace"] is None:
            raise HTTPException(status.HTTP_409_CONFLICT, "No published trace for this run")
        return run["trace"]

    @app.post("/runs/{run_id}/approve")
    def approve(run_id: str):
        return store.approve(LOCAL_OWNER, run_id)

    @app.post("/runs/{run_id}/retry", status_code=status.HTTP_202_ACCEPTED)
    def retry(run_id: str):
        return store.retry(LOCAL_OWNER, run_id)

    @app.post("/runs/{run_id}/cancel")
    def cancel(run_id: str):
        return store.cancel_run(LOCAL_OWNER, run_id)

    return app
