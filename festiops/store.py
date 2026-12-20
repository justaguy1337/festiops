"""Local event, fact and run storage with transactional publication."""

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import asdict, dataclass, field, replace
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
from time import time
from uuid import uuid4

from pydantic import TypeAdapter

from synapse import Engine
from synapse.models import Decision, EngineState, JsonValue, Run

from .demo import build_event, remove_volunteer, resize_roster
from .giftchain import CatalogItem, Recipient
from .logistics import (BOOKINGS_FACT, FIXTURE_SUPPLIES, LOGISTICS_ENTITY, LOGISTICS_FACT, SLOT_NAMES, SLOTS_FACT,
                        Supply, clock_minutes, record_inventory)
from .venues import (BACKUPS_FACT, FIXTURE_BACKUPS, ORIGINAL_VENUE_COST, PRIMARY_TERMS_FACT, PRIMARY_VENUE_ID,
                     VENUE_BOOKINGS_FACT, VENUE_OPTIONS_ENTITY, Venue, record_backups)
from .actions import ActionProvider, LocalActions

STATE = TypeAdapter(EngineState)
STAGED_DECISIONS = TypeAdapter(dict[str, Decision])
LEASE_ATTEMPTS = 3


_UNSET = object()  # tells "leave the date alone" apart from "clear the date"


class NotFound(LookupError):
    pass


class Conflict(RuntimeError):
    pass


@dataclass(frozen=True)
class Lease:
    id: str
    event_id: str
    revision: int
    token: str
    state: EngineState
    input_key: str = ""
    staged: dict[str, Decision] = field(default_factory=dict)


def apply_stock(engine: Engine, fact_id: str, expected_version: int, new_value: int, source: str) -> bool:
    versions = engine.fact_history(fact_id)
    if not fact_id.startswith("catalog/") or not versions:
        raise NotFound("Catalog fact not found")
    current = versions[-1]
    if current.version != expected_version:
        raise Conflict(f"Expected fact version {expected_version}, found {current.version}")
    item = CatalogItem.model_validate(current.value).model_dump()
    item["in_stock"] = new_value
    updated = engine.record_fact(fact_id, current.entity, CatalogItem.model_validate(item).model_dump(), source)
    return updated.version != current.version


def run_trace(snapshot: EngineState, result: Run) -> dict:
    return {**asdict(result), "contracts": [asdict(plan[-1].contract) for plan in snapshot.decisions.values()]}


class EventStore:
    def __init__(self, path: Path, *, clock: Callable[[], float] = time):
        self.path = path
        self._clock = clock
        path.parent.mkdir(parents=True, exist_ok=True)
        self._initialize()

    def _initialize(self) -> None:
        with self._transaction(write=True) as db:
            db.execute("""CREATE TABLE IF NOT EXISTS events (
                id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL,
                attendees INTEGER NOT NULL, revision INTEGER NOT NULL, state BLOB NOT NULL,
                published_revision INTEGER, active_run TEXT
            )""")
            db.execute("""CREATE TABLE IF NOT EXISTS runs (
                id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id),
                revision INTEGER NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
                lease_token TEXT, lease_until REAL, trace TEXT, error TEXT, approved_at REAL
            )""")
            db.execute("""CREATE TABLE IF NOT EXISTS updates (
                event_id TEXT NOT NULL REFERENCES events(id), id TEXT NOT NULL, payload TEXT NOT NULL,
                run_id TEXT NOT NULL REFERENCES runs(id), PRIMARY KEY (event_id, id)
            )""")
            columns = {column["name"] for column in db.execute("PRAGMA table_info(runs)")}
            for column in ("trigger", "source", "published_plan", "checkpoint", "checkpoint_key",
                           "dispatched_tasks", "timed_out_task"):
                if column not in columns:
                    db.execute(f"ALTER TABLE runs ADD COLUMN {column} TEXT")
            if "event_date" not in {column["name"] for column in db.execute("PRAGMA table_info(events)")}:
                db.execute("ALTER TABLE events ADD COLUMN event_date TEXT")
            db.execute("""CREATE TABLE IF NOT EXISTS bookings (
                event_id TEXT NOT NULL REFERENCES events(id), resource TEXT NOT NULL,
                start INTEGER NOT NULL, end INTEGER NOT NULL, PRIMARY KEY (event_id, resource, start, end)
            )""")
            # Existing dated publications already own logistics bookings. Backfill their venue reservations.
            for row in db.execute("""SELECT events.id,events.state FROM events WHERE event_date IS NOT NULL
                AND EXISTS(SELECT 1 FROM bookings WHERE event_id=events.id)
                AND NOT EXISTS(SELECT 1 FROM bookings WHERE event_id=events.id AND resource LIKE 'venue:%')""").fetchall():
                state = STATE.validate_json(row["state"])
                venue = state.decisions["venue"][-1].result
                start = clock_minutes(state.decisions["schedule"][-1].result["start"])
                venue_id = venue["id"] if isinstance(venue, dict) else PRIMARY_VENUE_ID
                db.execute("INSERT INTO bookings VALUES (?,?,?,?)", (row["id"], "venue:" + venue_id, start, start + 90))
            db.execute("""CREATE TABLE IF NOT EXISTS notifications (
                id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
                run_id TEXT NOT NULL, kind TEXT NOT NULL, message TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, read_at TEXT
            )""")
            db.execute("""CREATE TABLE IF NOT EXISTS shared_resources (
                owner TEXT NOT NULL, resource_id TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL,
                PRIMARY KEY(owner,resource_id,kind)
            )""")
            db.execute("""CREATE TABLE IF NOT EXISTS approved_actions (
                event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
                id TEXT NOT NULL, revision INTEGER NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL,
                approved_at REAL, receipt TEXT, PRIMARY KEY(event_id,id)
            )""")
            db.execute("CREATE TABLE IF NOT EXISTS guest_trials (owner TEXT PRIMARY KEY)")
            db.execute("INSERT INTO guest_trials(owner) SELECT DISTINCT owner FROM events WHERE owner IS NOT NULL ON CONFLICT DO NOTHING")
            self._initialize_notifications(db)

    def _initialize_notifications(self, db) -> None:
        db.execute("""CREATE TRIGGER IF NOT EXISTS notify_queued AFTER INSERT ON runs
            BEGIN INSERT OR IGNORE INTO notifications(id,event_id,run_id,kind,message)
            VALUES(NEW.id||':pending',NEW.event_id,NEW.id,'pending','Planning or disruption queued'); END""")
        db.execute("""CREATE TRIGGER IF NOT EXISTS notify_terminal AFTER UPDATE OF status ON runs
            WHEN NEW.status <> OLD.status AND NEW.status IN ('succeeded','failed','cancelled','superseded')
            BEGIN INSERT OR IGNORE INTO notifications(id,event_id,run_id,kind,message)
            VALUES(NEW.id||':'||NEW.status,NEW.event_id,NEW.id,NEW.status,
                CASE WHEN NEW.status='succeeded' THEN 'Plan published; approval pending'
                     ELSE COALESCE(NEW.error,NEW.status) END); END""")
        db.execute("""CREATE TRIGGER IF NOT EXISTS notify_approved AFTER UPDATE OF approved_at ON runs
            WHEN OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL
            BEGIN INSERT OR IGNORE INTO notifications(id,event_id,run_id,kind,message)
            VALUES(NEW.id||':approved',NEW.event_id,NEW.id,'approved','Plan approved'); END""")

    @contextmanager
    def _transaction(self, *, write: bool = False) -> Iterator[sqlite3.Connection]:
        db = sqlite3.connect(self.path, isolation_level=None)
        db.row_factory = sqlite3.Row
        try:
            db.execute("PRAGMA foreign_keys = ON")
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    @staticmethod
    def _event(db: sqlite3.Connection, owner: str, event_id: str) -> sqlite3.Row:
        row = db.execute("SELECT * FROM events WHERE id = ? AND owner = ?", (event_id, owner)).fetchone()
        if row is None:
            raise NotFound("Event not found")
        return row

    @staticmethod
    def _run(db: sqlite3.Connection, owner: str, run_id: str) -> sqlite3.Row:
        row = db.execute("""SELECT runs.* FROM runs JOIN events ON events.id = runs.event_id
            WHERE runs.id = ? AND events.owner = ?""", (run_id, owner)).fetchone()
        if row is None:
            raise NotFound("Run not found")
        return row

    @staticmethod
    def _enqueue(db: sqlite3.Connection, event_id: str, revision: int, trigger: str, source: str | None = None) -> str:
        run_id = uuid4().hex
        db.execute("""UPDATE runs SET status = 'superseded'
            WHERE event_id = ? AND status IN ('pending', 'running')""", (event_id,))
        db.execute("INSERT INTO runs (id, event_id, revision, status, trigger, source) VALUES (?, ?, ?, 'pending', ?, ?)",
                   (run_id, event_id, revision, trigger, source))
        db.execute("UPDATE events SET active_run = ? WHERE id = ?", (run_id, event_id))
        if trigger.startswith("Stock update"):
            state = STATE.validate_json(db.execute("SELECT state FROM events WHERE id=?", (event_id,)).fetchone()["state"])
            preferred = state.facts["preferred_gift"][-1].value
            stock = state.facts[f"catalog/{preferred}"][-1].value["in_stock"]
            volunteers = state.facts["volunteer_count"][-1].value
            if stock < volunteers:
                db.execute("INSERT OR IGNORE INTO notifications(id,event_id,run_id,kind,message) VALUES(?,?,?,?,?)",
                           (run_id + ":shortage", event_id, run_id, "stock_shortage",
                            f"Preferred gift stock: {stock} available for {volunteers} recipients"))
        return run_id

    def create_event(
        self, owner: str, name: str, attendees: int, volunteers: int, budget: int,
        *, recipients: list[dict[str, JsonValue]] | None = None,
        goal: str | None = None, event_date: str | None = None, template: str = "festival", guest: bool = False,
    ) -> dict:
        event_id = uuid4().hex
        engine = build_event(volunteer_count=volunteers, budget_limit=budget, attendees=attendees,
                             recipients=recipients, goal=goal)
        if template != "festival":
            engine.record_fact("event_template", "event_metadata", template, "Organiser template selection")
        with self._transaction(write=True) as db:
            if guest and not db.execute("INSERT INTO guest_trials(owner) VALUES (?) ON CONFLICT DO NOTHING", (owner,)).rowcount:
                raise Conflict("Your guest demo has already been used. Create an account to plan more events.")
            if event_date is not None:
                self._apply_shared_resources(db, owner, engine)
            db.execute("""INSERT INTO events (id, owner, name, attendees, revision, state, event_date)
                VALUES (?, ?, ?, ?, 1, ?, ?)""",
                       (event_id, owner, name, attendees, STATE.dump_json(engine.checkpoint()), event_date))
        return self.event(owner, event_id)

    def trial_used(self, owner: str) -> bool:
        with self._transaction() as db:
            return db.execute("SELECT 1 FROM guest_trials WHERE owner=?", (owner,)).fetchone() is not None

    def events(self, owner: str) -> list[dict]:
        with self._transaction() as db:
            rows = db.execute("SELECT * FROM events WHERE owner = ? ORDER BY name, id", (owner,))
            return [self._metadata(row) for row in rows]

    @staticmethod
    def _metadata(row: sqlite3.Row) -> dict:
        return {key: row[key] for key in
                ("id", "name", "attendees", "revision", "published_revision", "active_run", "event_date")}

    def event(self, owner: str, event_id: str) -> dict:
        with self._transaction() as db:
            return self._metadata(self._event(db, owner, event_id))

    def event_engine(self, owner: str, event_id: str) -> tuple[dict, Engine]:
        with self._transaction() as db:
            row = self._event(db, owner, event_id)
        return self._metadata(row), build_event(state=STATE.validate_json(row["state"]))

    def start_plan(self, owner: str, event_id: str) -> dict:
        with self._transaction(write=True) as db:
            row = self._event(db, owner, event_id)
            run_id = row["active_run"] or self._enqueue(db, event_id, row["revision"], "Initial plan")
            return self._accepted(self._run(db, owner, run_id))

    def notifications(self, owner: str, event_id: str) -> list[dict]:
        with self._transaction() as db:
            self._event(db, owner, event_id)
            return [dict(row) for row in db.execute(
                "SELECT notifications.*,runs.trigger FROM notifications JOIN runs ON runs.id=notifications.run_id "
                "WHERE notifications.event_id=? ORDER BY notifications.rowid DESC", (event_id,))]

    def read_notification(self, owner: str, event_id: str, notification_id: str) -> None:
        with self._transaction(write=True) as db:
            self._event(db, owner, event_id)
            if not db.execute("UPDATE notifications SET read_at=COALESCE(read_at,CURRENT_TIMESTAMP) "
                              "WHERE event_id=? AND id=?", (event_id, notification_id)).rowcount:
                raise NotFound("Notification not found")

    def actions(self, owner: str, event_id: str) -> list[dict]:
        with self._transaction() as db:
            self._event(db, owner, event_id)
            return [{**dict(row), "payload": json.loads(row["payload"])} for row in db.execute(
                "SELECT * FROM approved_actions WHERE event_id=? ORDER BY rowid DESC", (event_id,))]

    def request_action(self, owner: str, event_id: str, action_id: str, revision: int, kind: str, message: str) -> dict:
        if kind not in ("booking_request", "booking_cancellation", "notification"):
            raise Conflict("Unknown action kind")
        payload = json.dumps({"message": message}, sort_keys=True)
        with self._transaction(write=True) as db:
            event = self._event(db, owner, event_id)
            prior = db.execute("SELECT * FROM approved_actions WHERE event_id=? AND id=?",
                               (event_id, action_id)).fetchone()
            if prior is not None:
                if (prior["revision"], prior["kind"], prior["payload"]) != (revision, kind, payload):
                    raise Conflict("Action ID belongs to a different request")
                return {**dict(prior), "payload": json.loads(prior["payload"])}
            if event["revision"] != revision or event["published_revision"] != revision:
                raise Conflict("Use the current published revision")
            db.execute("INSERT INTO approved_actions(event_id,id,revision,kind,payload) VALUES(?,?,?,?,?)",
                       (event_id, action_id, revision, kind, payload))
            return {"id": action_id, "revision": revision, "kind": kind, "payload": {"message": message}}

    def approve_action(self, owner: str, event_id: str, action_id: str) -> None:
        with self._transaction(write=True) as db:
            event = self._event(db, owner, event_id)
            row = db.execute("SELECT * FROM approved_actions WHERE event_id=? AND id=?",
                             (event_id, action_id)).fetchone()
            if row is None:
                raise NotFound("Action not found")
            if event["revision"] != row["revision"] or event["published_revision"] != row["revision"]:
                raise Conflict("The requested action's plan is stale")
            db.execute("UPDATE approved_actions SET approved_at=COALESCE(approved_at,?) WHERE event_id=? AND id=?",
                       (self._clock(), event_id, action_id))

    def deliver_action(self, owner: str, event_id: str, action_id: str, provider: ActionProvider | None = None) -> str:
        # Serialize the revision check and dispatch. A retry uses the same provider idempotency key.
        with self._transaction(write=True) as db:
            event = self._event(db, owner, event_id)
            row = db.execute("SELECT * FROM approved_actions WHERE event_id=? AND id=?",
                             (event_id, action_id)).fetchone()
            if row is None:
                raise NotFound("Action not found")
            if row["receipt"]:
                return row["receipt"]
            if row["approved_at"] is None or event["revision"] != row["revision"] or event["published_revision"] != row["revision"]:
                raise Conflict("Action requires explicit approval of the current published revision")
            receipt = (provider if provider is not None else LocalActions()).deliver(
                key=f"{owner}/{event_id}/{action_id}", kind=row["kind"], payload=json.loads(row["payload"]))
            db.execute("UPDATE approved_actions SET receipt=? WHERE event_id=? AND id=?",
                       (receipt, event_id, action_id))
            return receipt

    def inventory(self, owner: str, event_id: str) -> dict:
        event, engine = self.event_engine(owner, event_id)
        state = engine.checkpoint()
        terms = state.facts.get(PRIMARY_TERMS_FACT, ())
        settings = terms[-1].value if terms else {}
        primary = Venue(PRIMARY_VENUE_ID, state.facts["venue"][-1].value,
                        state.facts["venue_capacity"][-1].value, settings.get("cost_inr", ORIGINAL_VENUE_COST),
                        state.facts["venue_available"][-1].value, settings.get("opens_at", 0),
                        settings.get("closes_at", 1440))
        return {"revision": event["revision"], "supplies": state.facts[LOGISTICS_FACT][-1].value,
                "venues": [asdict(primary), *state.facts[BACKUPS_FACT][-1].value]}

    @staticmethod
    def _record_resource(engine: Engine, resource: Supply | Venue, source: str) -> bool:
        if isinstance(resource, Venue) and resource.id == PRIMARY_VENUE_ID:
            revision = engine.checkpoint().revision
            engine.record_fact("venue", "event", resource.name, source)
            engine.record_fact("venue_capacity", "event", resource.capacity, source)
            engine.record_fact("venue_available", "event", resource.available, source)
            engine.record_fact(PRIMARY_TERMS_FACT, VENUE_OPTIONS_ENTITY,
                               {"cost_inr": resource.cost_inr, "opens_at": resource.opens_at,
                                "closes_at": resource.closes_at}, source)
            return engine.checkpoint().revision != revision
        key = LOGISTICS_FACT if isinstance(resource, Supply) else BACKUPS_FACT
        history = engine.fact_history(key)
        rows = [row for row in history[-1].value if row["id"] != resource.id]
        rows.append(asdict(resource))
        rows.sort(key=lambda row: row["id"])
        if isinstance(resource, Supply):
            record_inventory(engine, tuple(Supply(**row) for row in rows), source)
        else:
            record_backups(engine, tuple(Venue(**row) for row in rows), source)
        return engine.fact_history(key)[-1].version != history[-1].version

    @classmethod
    def _apply_shared_resources(cls, db: sqlite3.Connection, owner: str, engine: Engine) -> None:
        for row in db.execute("SELECT kind,payload FROM shared_resources WHERE owner=?", (owner,)):
            item = json.loads(row["payload"])
            resource = Venue(**item) if row["kind"] == "venue" else Supply(**item)
            cls._record_resource(engine, resource, "Shared resource inventory")

    def edit_resource(self, owner: str, event_id: str, *, update_id: str, expected_revision: int,
                      source: str, resource: Supply | Venue, shared: bool = False, quantity: int = 1) -> dict:
        if quantity < 1 or quantity > 20 or (quantity > 1 and
                (isinstance(resource, Venue) or resource.kind == "catering")):
            raise Conflict("Use one to twenty individual units for equipment")
        if resource.id.startswith("venue:"):
            raise Conflict("Resource IDs must not use the reserved venue prefix")
        resources = (resource,) if quantity == 1 else tuple(
            replace(resource, id=f"{resource.id}-{index}", name=f"{resource.name} #{index}")
            for index in range(1, quantity + 1))
        payload = json.dumps([expected_revision, source, asdict(resource), shared, quantity], sort_keys=True)

        def record_all(engine: Engine) -> bool:
            changes = [self._record_resource(engine, item, source) for item in resources]
            return any(changes)

        def edit(engine: Engine, event: sqlite3.Row) -> bool:
            if expected_revision != event["revision"]:
                raise Conflict("Resource inventory revision changed")
            return record_all(engine) or shared

        def propagate(db: sqlite3.Connection) -> None:
            if not shared:
                return
            kind = "venue" if isinstance(resource, Venue) else "supply"
            db.executemany("INSERT INTO shared_resources VALUES (?,?,?,?) ON CONFLICT(owner,resource_id,kind) "
                           "DO UPDATE SET payload=excluded.payload",
                           [(owner, item.id, kind, json.dumps(asdict(item), sort_keys=True)) for item in resources])
            for row in db.execute("SELECT * FROM events WHERE owner=? AND event_date IS NOT NULL AND id<>?",
                                  (owner, event_id)).fetchall():
                engine = build_event(state=STATE.validate_json(row["state"]))
                if record_all(engine):
                    revision = row["revision"] + 1
                    db.execute("UPDATE events SET revision=?,state=? WHERE id=?",
                               (revision, STATE.dump_json(engine.checkpoint()), row["id"]))
                    self._enqueue(db, row["id"], revision, "Shared resource inventory edit", source)

        return self._accept_update(owner, event_id, update_id, payload, "Resource inventory edit", source, edit, propagate)

    @staticmethod
    def _accepted(row: sqlite3.Row) -> dict:
        return {"status": "accepted", "job_id": row["id"], "project_revision": row["revision"],
                "execution_status": row["status"]}

    def update_stock(
        self, owner: str, event_id: str, *, update_id: str, fact_id: str, expected_version: int,
        new_value: int, source: str,
    ) -> dict:
        payload = json.dumps([fact_id, expected_version, new_value, source])
        return self._accept_update(
            owner, event_id, update_id, payload, f"Stock update · {fact_id}", source,
            lambda engine, _: apply_stock(engine, fact_id, expected_version, new_value, source),
        )

    def edit_gift_price(self, owner: str, event_id: str, *, update_id: str, fact_id: str,
                        expected_version: int, unit_price: int, source: str) -> dict:
        payload = json.dumps(["gift price", fact_id, expected_version, unit_price, source])
        def edit(engine, event):
            history = engine.fact_history(fact_id)
            if not fact_id.startswith("catalog/") or not history:
                raise NotFound("Catalog item not found")
            old = history[-1]
            if old.version != expected_version:
                raise Conflict("Catalog fact version changed")
            value = CatalogItem.model_validate({**old.value, "unit_price": unit_price}).model_dump()
            return engine.record_fact(fact_id, old.entity, value, source).version != old.version
        return self._accept_update(owner, event_id, update_id, payload, "Gift price edit", source, edit)

    def edit_recipient(self, owner: str, event_id: str, *, update_id: str, expected_revision: int,
                       recipient: Recipient, source: str) -> dict:
        payload = json.dumps(["recipient edit", expected_revision, recipient.model_dump(), source], sort_keys=True)
        def edit(engine, event):
            if event["revision"] != expected_revision:
                raise Conflict("Event revision changed")
            prior = engine.fact_history("recipients")[-1]
            if not any(item["id"] == recipient.id for item in prior.value):
                raise NotFound("Recipient not found")
            known = {key.removeprefix("catalog/") for key in engine.checkpoint().facts if key.startswith("catalog/")}
            if not set(recipient.preferred_skus + recipient.excluded_skus) <= known:
                raise Conflict("Preferences must reference known catalog SKUs")
            roster = [recipient.model_dump() if item["id"] == recipient.id else item for item in prior.value]
            return engine.record_fact("recipients", "event", roster, source).version != prior.version
        return self._accept_update(owner, event_id, update_id, payload, "Recipient preferences edit", source, edit)

    def edit_slot(
        self, owner: str, event_id: str, *, update_id: str, activity: str, start: str, end: str,
        expected_revision: int, source: str,
    ) -> dict:
        if activity not in SLOT_NAMES or start >= end:
            raise Conflict("Choose a schedule slot with an end time after its start time.")
        payload = json.dumps([activity, start, end, expected_revision, source])

        def edit(engine: Engine, event: sqlite3.Row) -> bool:
            if event["revision"] != expected_revision or event["published_revision"] is None:
                raise Conflict("The published schedule changed. Refresh it before editing a slot.")
            previous = engine.fact_history(SLOTS_FACT)
            slots = dict(previous[-1].value) if previous else {}
            if slots.get(activity) == [clock_minutes(start), clock_minutes(end)]:
                return False
            slots[activity] = [clock_minutes(start), clock_minutes(end)]
            engine.record_fact(SLOTS_FACT, LOGISTICS_ENTITY, slots, source)
            if activity == "Gift pickup":
                engine.record_fact("gift_pickup_time", "event", start, source)
                engine.record_fact("pickup_slot", "event", f"{start} at the welcome desk", source)
            return True

        return self._accept_update(owner, event_id, update_id, payload, "Schedule edit", source, edit)

    def edit_event_inputs(
        self, owner: str, event_id: str, *, update_id: str, expected_revision: int, source: str,
        start: str | None, budget_inr: int | None, attendees: int | None,
    ) -> dict:
        values = {"start": start, "budget_limit": budget_inr, "attendees": attendees}
        payload = json.dumps([values, expected_revision, source], sort_keys=True)

        def edit(engine: Engine, event: sqlite3.Row) -> bool:
            if event["revision"] != expected_revision or event["published_revision"] is None:
                raise Conflict("The event revision changed. Refresh it before editing planning inputs.")
            if attendees is not None and attendees < engine.fact_history("volunteer_count")[-1].value:
                raise Conflict("Attendee count must cover the current volunteer roster.")
            changed = False
            for key, value in values.items():
                if value is not None and value != engine.fact_history(key)[-1].value:
                    engine.record_fact(key, "event", value, source)
                    changed = True
            return changed

        return self._accept_update(owner, event_id, update_id, payload, "Planning inputs edit", source, edit)

    def rename_event(self, owner: str, event_id: str, name: str) -> dict:
        with self._transaction(write=True) as db:
            self._event(db, owner, event_id)
            db.execute("UPDATE events SET name = ? WHERE id = ?", (name, event_id))
            return self._metadata(self._event(db, owner, event_id))

    def edit_event_details(
        self, owner: str, event_id: str, *, update_id: str, expected_revision: int, source: str,
        volunteer_count: int | None = None, event_date: object = _UNSET,
    ) -> dict:
        """Change the roster size or the event date; either reruns only the tasks that depend on it."""
        new_date = None if event_date is _UNSET else event_date
        payload = json.dumps([volunteer_count, "keep" if event_date is _UNSET else event_date,
                              expected_revision, source])
        moved = False

        def edit(engine: Engine, event: sqlite3.Row) -> bool:
            nonlocal moved
            if event["revision"] != expected_revision or event["published_revision"] is None:
                raise Conflict("The event revision changed. Refresh it before editing event details.")
            changed = False
            if volunteer_count is not None:
                if volunteer_count > engine.fact_history("attendees")[-1].value:
                    raise Conflict("Volunteer count cannot exceed the attendee count.")
                changed = resize_roster(engine, volunteer_count, source)
            if event_date is not _UNSET and new_date != event["event_date"]:
                moved = changed = True
                if not new_date and engine.fact_history(BOOKINGS_FACT):
                    # Without a date the event shares nothing, so drop the old date's reservations.
                    engine.record_fact(BOOKINGS_FACT, LOGISTICS_ENTITY, [], source)
                    if engine.fact_history(VENUE_BOOKINGS_FACT):
                        engine.record_fact(VENUE_BOOKINGS_FACT, VENUE_OPTIONS_ENTITY, [], source)
            return changed

        def move(db: sqlite3.Connection) -> None:
            if moved:
                db.execute("UPDATE events SET event_date = ? WHERE id = ?", (new_date, event_id))
                db.execute("DELETE FROM bookings WHERE event_id = ?", (event_id,))
                if new_date:
                    row = self._event(db, owner, event_id)
                    engine = build_event(state=STATE.validate_json(row["state"]))
                    self._apply_shared_resources(db, owner, engine)
                    db.execute("UPDATE events SET state=? WHERE id=?", (STATE.dump_json(engine.checkpoint()), event_id))

        return self._accept_update(owner, event_id, update_id, payload, "Event details edit", source, edit,
                                   on_change=move)

    def delete_event(self, owner: str, event_id: str) -> None:
        with self._transaction(write=True) as db:
            self._event(db, owner, event_id)
            if db.execute("SELECT 1 FROM runs WHERE event_id = ? AND status IN ('pending', 'running')",
                          (event_id,)).fetchone():
                raise Conflict("Cancel the running job first, then delete the event.")
            for table in ("updates", "bookings", "runs"):
                db.execute(f"DELETE FROM {table} WHERE event_id = ?", (event_id,))
            db.execute("DELETE FROM events WHERE id = ?", (event_id,))

    def cancel_venue(
        self, owner: str, event_id: str, *, update_id: str, venue_id: str, expected_revision: int, source: str,
    ) -> dict:
        payload = json.dumps({"venue_id": venue_id, "expected_revision": expected_revision, "source": source})

        def cancel(engine: Engine, event: sqlite3.Row) -> bool:
            history = engine.decision_history("venue")
            if (event["revision"] != expected_revision or event["published_revision"] != expected_revision
                    or not history):
                raise Conflict("The published venue changed. Refresh the plan before reporting a cancellation.")
            selected = history[-1].result
            selected_id = selected["id"] if isinstance(selected, dict) else PRIMARY_VENUE_ID
            if selected_id != venue_id:
                raise Conflict("Only the current published venue can be cancelled.")
            previous = engine.fact_history(BACKUPS_FACT)
            backups = tuple(Venue(**item) for item in previous[-1].value) if previous else FIXTURE_BACKUPS
            if venue_id == PRIMARY_VENUE_ID:
                if not previous:
                    record_backups(engine, backups, "local venue directory")
                engine.record_fact("venue_available", "event", False, source)
            else:
                record_backups(engine, tuple(
                    replace(venue, available=False) if venue.id == venue_id else venue for venue in backups
                ), source)
            return True

        return self._accept_update(owner, event_id, update_id, payload, "Venue cancellation", source, cancel)

    def cancel_volunteer(
        self, owner: str, event_id: str, *, update_id: str, volunteer_id: str, expected_revision: int, source: str,
    ) -> dict:
        payload = json.dumps({"volunteer_id": volunteer_id, "expected_revision": expected_revision, "source": source})

        def cancel(engine: Engine, event: sqlite3.Row) -> bool:
            if event["revision"] != expected_revision or event["published_revision"] != expected_revision:
                raise Conflict("The published plan changed. Refresh the roster before reporting a cancellation.")
            if not remove_volunteer(engine, volunteer_id, source):
                raise NotFound("Volunteer not found in the current roster")
            return True

        return self._accept_update(owner, event_id, update_id, payload, "Volunteer cancellation", source, cancel)

    def mark_supply_unavailable(
        self, owner: str, event_id: str, *, update_id: str, supply_id: str, expected_revision: int, source: str,
    ) -> dict:
        payload = json.dumps({"supply_id": supply_id, "expected_revision": expected_revision, "source": source})

        def mark(engine: Engine, event: sqlite3.Row) -> bool:
            if event["revision"] != expected_revision or event["published_revision"] != expected_revision:
                raise Conflict("The published schedule changed. Refresh before reporting an unavailable supplier.")
            schedule = engine.decision_history("schedule")[-1].result
            logistics = schedule.get("logistics", {})
            selected = [logistics.get("vendor", {}), *logistics.get("equipment", [])]
            if supply_id not in {booking.get("id") for booking in selected}:
                raise NotFound("Supplier or equipment is not in the published schedule")
            history = engine.fact_history(LOGISTICS_FACT)
            inventory = tuple(Supply(**item) for item in history[-1].value) if history else FIXTURE_SUPPLIES
            record_inventory(engine, tuple(
                replace(supply, available=False) if supply.id == supply_id else supply for supply in inventory
            ), source)
            return True

        return self._accept_update(owner, event_id, update_id, payload, "Supply disruption", source, mark)

    def _accept_update(
        self, owner: str, event_id: str, update_id: str, payload: str, trigger: str, source: str,
        apply: Callable[[Engine, sqlite3.Row], bool],
        on_change: Callable[[sqlite3.Connection], None] | None = None,
    ) -> dict:
        with self._transaction(write=True) as db:
            row = self._event(db, owner, event_id)
            prior = db.execute("SELECT * FROM updates WHERE event_id = ? AND id = ?",
                               (event_id, update_id)).fetchone()
            if prior is not None:
                if prior["payload"] != payload:
                    raise Conflict("Update ID is already bound to a different request")
                return self._accepted(self._run(db, owner, prior["run_id"]))
            engine = build_event(state=STATE.validate_json(row["state"]))
            changed = apply(engine, row)
            revision = row["revision"] + int(changed)
            if changed:
                db.execute("UPDATE events SET revision = ?, state = ?, attendees = ? WHERE id = ?",
                           (revision, STATE.dump_json(engine.checkpoint()),
                            engine.fact_history("attendees")[-1].value, event_id))
                if on_change is not None:
                    on_change(db)
            run_id = row["active_run"]
            if changed or run_id is None:
                run_id = self._enqueue(db, event_id, revision, trigger, source)
            db.execute("INSERT INTO updates VALUES (?, ?, ?, ?)", (event_id, update_id, payload, run_id))
            return self._accepted(self._run(db, owner, run_id))

    def run(self, owner: str, run_id: str) -> dict:
        with self._transaction() as db:
            row = self._run(db, owner, run_id)
        return self._run_summary(row)

    @staticmethod
    def _run_summary(row: sqlite3.Row) -> dict:
        return {"id": row["id"], "event_id": row["event_id"], "project_revision": row["revision"],
                "status": row["status"], "attempts": row["attempts"], "error": row["error"],
                "approved_at": row["approved_at"], "trigger": row["trigger"], "source": row["source"],
                "dispatched_tasks": json.loads(row["dispatched_tasks"] or "[]"),
                "timed_out_task": row["timed_out_task"],
                "snapshot_available": bool(row["snapshot_available"] if "snapshot_available" in row.keys()
                                           else row["published_plan"] is not None),
                "trace": json.loads(row["trace"]) if row["trace"] is not None else None}

    def run_history(self, owner: str, event_id: str) -> dict:
        with self._transaction() as db:
            event = self._event(db, owner, event_id)
            rows = db.execute("""SELECT id, event_id, revision, status, attempts, error, approved_at,
                trigger, source, trace, dispatched_tasks, timed_out_task, published_plan IS NOT NULL AS snapshot_available
                FROM runs WHERE event_id = ? ORDER BY rowid DESC""", (event_id,))
            return {"published_revision": event["published_revision"],
                    "runs": [self._run_summary(row) for row in rows]}

    def compare_runs(self, owner: str, event_id: str, before: str, after: str) -> dict:
        with self._transaction() as db:
            self._event(db, owner, event_id)
            snapshots = []
            for run_id in (before, after):
                row = db.execute("SELECT rowid, * FROM runs WHERE event_id = ? AND id = ?", (event_id, run_id)).fetchone()
                if row is None:
                    raise NotFound("Run not found for this event")
                if row["status"] != "succeeded":
                    raise Conflict("Only successful published runs can be compared")
                snapshots.append({"run": self._run_summary(row), "outputs": json.loads(row["published_plan"])
                                  if row["published_plan"] is not None else None, "position": row["rowid"]})
            if snapshots[0].pop("position") >= snapshots[1].pop("position"):
                raise Conflict("Choose an older run for Before and a newer run for After")
            old, new = (snapshot["outputs"] for snapshot in snapshots)
            changed = None if old is None or new is None else sorted(
                task for task in old.keys() | new.keys()
                if task not in old or task not in new or old[task] != new[task]
            )
            return {"before": snapshots[0], "after": snapshots[1], "changed": changed}

    def run_evidence(self, owner: str, event_id: str, run_id: str, task: str) -> dict:
        with self._transaction() as db:
            event = self._event(db, owner, event_id)
            run = self._run(db, owner, run_id)
            if run["event_id"] != event_id:
                raise NotFound("Run not found for this event")
            trace = json.loads(run["trace"]) if run["trace"] else {}
            contract = next((row for row in trace.get("contracts", ()) if row["task_id"] == task), None)
            if contract is None:
                return {"contract": None, "decision": None, "facts": []}
            state = STATE.validate_json(event["state"])
            decision = next((item for item in reversed(state.decisions.get(task, ()))
                             if json.loads(json.dumps(asdict(item.contract))) == contract), None)
            facts = [{"id": key, "version": version, "fact": next(
                (fact for fact in state.facts.get(key, ()) if fact.version == version), None
            )} for key, version in contract["fact_versions"]]
            return {"contract": contract, "decision": decision, "facts": facts}

    def approve(self, owner: str, run_id: str) -> dict:
        with self._transaction(write=True) as db:
            run = self._run(db, owner, run_id)
            event = self._event(db, owner, run["event_id"])
            if (run["status"] != "succeeded" or event["active_run"] != run_id
                    or event["revision"] != run["revision"] or event["published_revision"] != run["revision"]):
                raise Conflict("Only the current published plan revision can be approved")
            approved = run["approved_at"]
            if approved is None:
                approved = self._clock()
                db.execute("UPDATE runs SET approved_at = ? WHERE id = ?", (approved, run_id))
            return {"run_id": run_id, "project_revision": run["revision"], "approved_at": approved}

    def retry(self, owner: str, run_id: str) -> dict:
        with self._transaction(write=True) as db:
            run = self._run(db, owner, run_id)
            event = self._event(db, owner, run["event_id"])
            if run["status"] not in ("failed", "cancelled") or event["active_run"] != run_id:
                raise Conflict("Only the current failed or cancelled run can be retried")
            new_run = self._enqueue(db, event["id"], event["revision"], "Retry", run["source"])
            db.execute("UPDATE runs SET checkpoint = ?, checkpoint_key = ? WHERE id = ?",
                       (run["checkpoint"], run["checkpoint_key"], new_run))
            return self._accepted(self._run(db, owner, new_run))

    def cancel_run(self, owner: str, run_id: str) -> dict:
        with self._transaction(write=True) as db:
            run = self._run(db, owner, run_id)
            if run["status"] not in ("pending", "running"):
                raise Conflict("Only a pending or running job can be cancelled")
            db.execute("""UPDATE runs SET status = 'cancelled', error = 'Run cancelled by organiser',
                lease_token = NULL, lease_until = NULL WHERE id = ?""", (run_id,))
            return self._run_summary(self._run(db, owner, run_id))

    def lease_active(self, lease: Lease) -> bool:
        with self._transaction() as db:
            return db.execute("""SELECT 1 FROM runs WHERE id = ? AND status = 'running'
                 AND lease_token = ? AND lease_until > ?""", (lease.id, lease.token, self._clock())).fetchone() is not None

    def save_staged(self, lease: Lease, staged: dict[str, Decision]) -> None:
        with self._transaction(write=True) as db:
            db.execute("""UPDATE runs SET checkpoint = ?, checkpoint_key = ?
                WHERE id = ? AND status = 'running' AND lease_token = ? AND lease_until > ?""",
                       (STAGED_DECISIONS.dump_json(staged), lease.input_key, lease.id, lease.token, self._clock()))

    def record_dispatch(self, lease: Lease, tasks: tuple[str, ...]) -> None:
        with self._transaction(write=True) as db:
            db.execute("""UPDATE runs SET dispatched_tasks = ?
                WHERE id = ? AND status = 'running' AND lease_token = ? AND lease_until > ?""",
                       (json.dumps(tasks), lease.id, lease.token, self._clock()))

    def claim(self, *, lease_seconds: int = 300) -> Lease | None:
        if lease_seconds <= 0:
            raise ValueError("A positive lease duration is required")
        with self._transaction(write=True) as db:
            now = self._clock()
            db.execute("""UPDATE runs SET status = 'failed', error = 'Execution lease expired'
                WHERE status = 'running' AND lease_until <= ? AND attempts >= ?""", (now, LEASE_ATTEMPTS))
            row = db.execute("""SELECT runs.*, events.state FROM runs
                JOIN events ON events.active_run = runs.id AND events.id = runs.event_id
                    AND events.revision = runs.revision
                WHERE runs.status = 'pending' OR (runs.status = 'running' AND runs.lease_until <= ?)
                ORDER BY runs.rowid LIMIT 1""", (now,)).fetchone()
            if row is None:
                return None
            token = uuid4().hex
            db.execute("""UPDATE runs SET status = 'running', attempts = attempts + 1,
                lease_token = ?, lease_until = ?, dispatched_tasks = NULL WHERE id = ?""",
                       (token, now + lease_seconds, row["id"]))
            state = STATE.validate_json(row["state"])
            event = db.execute("SELECT * FROM events WHERE id = ?", (row["event_id"],)).fetchone()
            reservations = self._reservations(db, event) if event["event_date"] is not None else []
            input_key = sha256(b"local-checkpoint-v1\0" + row["state"]
                               + json.dumps(reservations, sort_keys=True).encode()).hexdigest()
            if event["event_date"] is not None:
                engine = build_event(state=state)
                engine.record_fact(BOOKINGS_FACT, LOGISTICS_ENTITY,
                                   [item for item in reservations if not item["resource"].startswith("venue:")],
                                   "Published bookings in this workspace")
                engine.record_fact(VENUE_BOOKINGS_FACT, VENUE_OPTIONS_ENTITY,
                                   [item for item in reservations if item["resource"].startswith("venue:")],
                                   "Published venue bookings in this workspace")
                state = engine.checkpoint()
            staged = (STAGED_DECISIONS.validate_json(row["checkpoint"])
                      if row["checkpoint"] is not None and row["checkpoint_key"] == input_key else {})
            return Lease(row["id"], row["event_id"], row["revision"], token, state, input_key, staged)

    @staticmethod
    def _reservations(db: sqlite3.Connection, event: sqlite3.Row) -> list[dict]:
        return [dict(row) for row in db.execute("""SELECT resource, start, end FROM bookings
            JOIN events ON events.id = bookings.event_id
            WHERE events.owner = ? AND events.event_date = ? AND events.id != ?
            ORDER BY resource, start, end""", (event["owner"], event["event_date"], event["id"]))]

    def complete(self, lease: Lease, engine: Engine, result: Run) -> bool:
        snapshot = engine.checkpoint()
        outputs = {task: history[-1].result for task, history in snapshot.decisions.items()}
        return self._finish(lease, state=STATE.dump_json(snapshot), trace=json.dumps(run_trace(snapshot, result)),
                            published_plan=outputs)

    def fail(self, lease: Lease, error: str, *, timed_out_task: str | None = None) -> bool:
        return self._finish(lease, error=error, timed_out_task=timed_out_task)

    def _finish(
        self, lease: Lease, *, state: bytes | None = None, trace: str | None = None, error: str | None = None,
        published_plan: dict | None = None,
        timed_out_task: str | None = None,
    ) -> bool:
        with self._transaction(write=True) as db:
            bookings = []
            if published_plan is not None:
                event = db.execute("SELECT * FROM events WHERE id = ?", (lease.event_id,)).fetchone()
                if event["event_date"] is not None:
                    logistics = published_plan["schedule"]["logistics"]
                    bookings = [(item["id"], clock_minutes(item["start"]), clock_minutes(item["end"]))
                                for item in [logistics["vendor"], *logistics["equipment"]]]
                    start = clock_minutes(published_plan["schedule"]["start"])
                    venue = published_plan["venue"]
                    bookings.append(("venue:" + venue["id"], start, start + 90))
                    reserved = self._reservations(db, event)
                    if any(resource == row["resource"] and start < row["end"] and row["start"] < end
                           for resource, start, end in bookings for row in reserved):
                        error = "A resource was booked by another event during this run. Retry with current availability."
                        state = trace = published_plan = None
            changed = db.execute("""UPDATE runs SET status = ?, trace = ?, error = ?, published_plan = ?, timed_out_task = ?,
                lease_token = NULL, lease_until = NULL
                WHERE id = ? AND event_id = ? AND revision = ? AND status = 'running'
                    AND lease_token = ? AND lease_until > ?
                    AND EXISTS (SELECT 1 FROM events WHERE id = ? AND revision = ? AND active_run = ?)""",
                ("failed" if error is not None else "succeeded", trace, error,
                 json.dumps(published_plan, sort_keys=True) if published_plan is not None else None,
                 timed_out_task, lease.id, lease.event_id,
                 lease.revision, lease.token, self._clock(), lease.event_id, lease.revision, lease.id))
            if changed.rowcount != 1:
                return False
            if state is not None:
                db.execute("UPDATE runs SET checkpoint = NULL, checkpoint_key = NULL WHERE id = ?", (lease.id,))
                db.execute("UPDATE events SET state = ?, published_revision = ? WHERE id = ?",
                           (state, lease.revision, lease.event_id))
                db.execute("DELETE FROM bookings WHERE event_id = ?", (lease.event_id,))
                db.executemany("INSERT INTO bookings (event_id, resource, start, end) VALUES (?, ?, ?, ?)",
                               [(lease.event_id, resource, start, end) for resource, start, end in bookings])
            return True
