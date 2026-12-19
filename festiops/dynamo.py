"""DynamoDB event checkpoints, update deduplication and fenced job execution."""

from collections.abc import Callable
import json
from time import time
from uuid import uuid4

from boto3.dynamodb.types import TypeDeserializer, TypeSerializer
from botocore.exceptions import ClientError

from synapse import Engine
from synapse.models import JsonValue, Run

from .demo import build_event
from .store import LEASE_ATTEMPTS, STATE, Conflict, Lease, NotFound, apply_stock, run_trace

_MAX_PAYLOAD = 350 * 1024
_SERIALIZER = TypeSerializer()
_DESERIALIZER = TypeDeserializer()
_EVENT_REVISION = "#rev = :revision AND #head = :head AND #active = :active"
_EVENT_NAMES = {"#rev": "revision", "#head": "checkpoint", "#active": "active_run"}


class LeaseBusy(RuntimeError):
    """The stream record must be retried after an outstanding claim or race."""


class CheckpointTooLarge(ValueError):
    pass


def _attributes(values: dict) -> dict:
    return {key: _SERIALIZER.serialize(value) for key, value in values.items()}


def _event_key(event_id: str, sort_key: str = "META") -> dict:
    return {"PK": f"EVENT#{event_id}", "SK": sort_key}


def _event_values(event: dict) -> dict:
    return {":revision": event["revision"], ":head": event["checkpoint"], ":active": event["active_run"]}


class DynamoEventStore:
    def __init__(self, client, table_name: str, *, clock: Callable[[], float] = time):
        self._client = client
        self._table = table_name
        self._clock = clock

    def _get(self, event_id: str, sort_key: str = "META") -> dict | None:
        response = self._client.get_item(
            TableName=self._table, Key=_attributes(_event_key(event_id, sort_key)), ConsistentRead=True,
        )
        item = response.get("Item")
        return {key: _DESERIALIZER.deserialize(value) for key, value in item.items()} if item else None

    def _put(self, item: dict, condition: str = "attribute_not_exists(PK)", *,
             names: dict | None = None, values: dict | None = None) -> dict:
        write = {"TableName": self._table, "Item": _attributes(item), "ConditionExpression": condition}
        if names:
            write["ExpressionAttributeNames"] = names
        if values:
            write["ExpressionAttributeValues"] = _attributes(values)
        return {"Put": write}

    def _transact(self, *actions: dict) -> bool:
        try:
            self._client.transact_write_items(TransactItems=list(actions))
        except ClientError as error:
            if error.response["Error"]["Code"] == "TransactionCanceledException":
                reasons = {item.get("Code") for item in error.response.get("CancellationReasons", ())}
                if "ConditionalCheckFailed" in reasons and reasons <= {None, "None", "ConditionalCheckFailed"}:
                    return False
            raise
        return True

    def _replace_event(self, previous: dict, item: dict) -> dict:
        return self._put(item, _EVENT_REVISION, names=_EVENT_NAMES, values=_event_values(previous))

    def _check_event(self, event: dict) -> dict:
        return {"ConditionCheck": {
            "TableName": self._table, "Key": _attributes(_event_key(event["id"])),
            "ConditionExpression": _EVENT_REVISION, "ExpressionAttributeNames": _EVENT_NAMES,
            "ExpressionAttributeValues": _attributes(_event_values(event)),
        }}

    @staticmethod
    def _checkpoint(event_id: str, engine: Engine) -> dict:
        data = STATE.dump_json(engine.checkpoint())
        if len(data) > _MAX_PAYLOAD:
            raise CheckpointTooLarge("Event checkpoint exceeds the DynamoDB prototype limit")
        return {**_event_key(event_id, f"STATE#{uuid4().hex}"), "kind": "CHECKPOINT", "state": data.decode()}

    def _restore(self, event: dict) -> Engine:
        state = self._get(event["id"], event["checkpoint"])
        if state is None:
            raise RuntimeError("Published event checkpoint is missing")
        return build_event(state=STATE.validate_json(state["state"]))

    def _owned(self, owner: str, event_id: str) -> dict:
        event = self._get(event_id)
        if event is None or event["owner"] != owner:
            raise NotFound("Event not found")
        return event

    def create_event(self, owner: str, name: str, attendees: int, volunteers: int, budget: int, *,
                     recipients: list[dict[str, JsonValue]] | None = None, goal: str | None = None) -> str:
        event_id = uuid4().hex
        engine = build_event(volunteer_count=volunteers, budget_limit=budget, attendees=attendees,
                             recipients=recipients, goal=goal)
        state = self._checkpoint(event_id, engine)
        event = {**_event_key(event_id), "kind": "EVENT", "owner": owner, "id": event_id, "name": name,
                 "attendees": attendees, "revision": 1, "published_revision": 0, "active_run": "",
                 "checkpoint": state["SK"]}
        if not self._transact(self._put(event), self._put(state)):
            raise Conflict("Event already exists")
        return event_id

    def event_engine(self, owner: str, event_id: str) -> tuple[dict, Engine]:
        event = self._owned(owner, event_id)
        return event, self._restore(event)

    @staticmethod
    def _new_job(event_id: str, revision: int) -> dict:
        run_id = uuid4().hex
        return {**_event_key(event_id, f"RUN#{run_id}"), "kind": "JOB", "id": run_id, "event_id": event_id,
                "revision": revision, "status": "pending", "attempts": 0}

    def start_plan(self, owner: str, event_id: str) -> str:
        for _ in range(3):
            event = self._owned(owner, event_id)
            if event["active_run"]:
                return event["active_run"]
            job = self._new_job(event_id, event["revision"])
            if self._transact(self._replace_event(event, {**event, "active_run": job["id"]}), self._put(job)):
                return job["id"]
        raise Conflict("Event changed while starting the plan")

    def update_stock(self, owner: str, event_id: str, *, update_id: str, fact_id: str, expected_version: int,
                     new_value: int, source: str) -> str:
        sort_key = f"UPDATE#{update_id}"
        payload = [fact_id, expected_version, new_value, source]
        for _ in range(3):
            event = self._owned(owner, event_id)
            prior = self._get(event_id, sort_key)
            if prior is not None:
                if prior["payload"] != payload:
                    raise Conflict("Update ID is already bound to a different request")
                return prior["run_id"]

            engine = self._restore(event)
            changed = apply_stock(engine, fact_id, expected_version, new_value, source)
            revision = event["revision"] + int(changed)
            writes = []
            head = event["checkpoint"]
            if changed:
                state = self._checkpoint(event_id, engine)
                head = state["SK"]
                writes.append(self._put(state))
            run_id = event["active_run"]
            if changed or not run_id:
                job = self._new_job(event_id, revision)
                run_id = job["id"]
                writes.append(self._put(job))
                writes.append(self._replace_event(event, {
                    **event, "revision": revision, "checkpoint": head, "active_run": run_id,
                }))
            else:
                writes.append(self._check_event(event))
            writes.append(self._put({**_event_key(event_id, sort_key), "kind": "UPDATE",
                                     "payload": payload, "run_id": run_id}))
            if self._transact(*writes):
                return run_id
        raise Conflict("Event changed while accepting the update")

    def run(self, owner: str, event_id: str, run_id: str) -> dict:
        event = self._owned(owner, event_id)
        job = self._get(event_id, f"RUN#{run_id}")
        if job is None:
            raise NotFound("Run not found")
        if job["status"] in {"pending", "running"} and event["active_run"] != run_id:
            job["status"] = "superseded"
        if "trace" in job:
            job["trace"] = json.loads(job["trace"])
        return job

    def retry(self, owner: str, event_id: str, run_id: str) -> str:
        event = self._owned(owner, event_id)
        job = self.run(owner, event_id, run_id)
        if job["status"] != "failed" or event["active_run"] != run_id:
            raise Conflict("Only the current failed run can be retried")
        replacement = self._new_job(event_id, event["revision"])
        if not self._transact(self._replace_event(event, {**event, "active_run": replacement["id"]}),
                              self._put(replacement)):
            raise Conflict("Event changed while retrying the plan")
        return replacement["id"]

    def claim_run(self, event_id: str, run_id: str, *, lease_seconds: int = 330) -> Lease | None:
        if lease_seconds <= 0:
            raise ValueError("A positive lease duration is required")
        job = self._get(event_id, f"RUN#{run_id}")
        if job is None or job["status"] not in {"pending", "running"}:
            return None
        event = self._get(event_id)
        if event is None or event["active_run"] != run_id or event["revision"] != job["revision"]:
            return None
        now = int(self._clock())
        pending = job["status"] == "pending"
        if not pending and job["lease_until"] > now:
            raise LeaseBusy("Run has an active lease")
        token = uuid4().hex
        exhausted = job["attempts"] >= LEASE_ATTEMPTS
        if exhausted:
            staged = {key: value for key, value in job.items() if key not in {"lease_token", "lease_until"}}
            staged.update({"status": "failed", "error": "Execution lease expired"})
        else:
            staged = {**job, "status": "running", "attempts": job["attempts"] + 1,
                      "lease_token": token, "lease_until": now + lease_seconds}
        names = {"#status": "status"}
        values = {":status": job["status"]}
        condition = "#status = :status"
        if not pending:
            condition += " AND lease_token = :token AND lease_until <= :now"
            values.update({":token": job["lease_token"], ":now": now})
        if not self._transact(self._check_event(event), self._put(staged, condition, names=names, values=values)):
            raise LeaseBusy("Run changed while claiming it")
        if exhausted:
            return None
        return Lease(run_id, event_id, int(job["revision"]), token, self._restore(event).checkpoint())

    def complete(self, lease: Lease, engine: Engine, result: Run) -> bool:
        try:
            state = self._checkpoint(lease.event_id, engine)
        except CheckpointTooLarge as error:
            return self.fail(lease, str(error))
        trace = json.dumps(run_trace(engine.checkpoint(), result), separators=(",", ":"))
        if len(trace.encode()) > _MAX_PAYLOAD:
            return self.fail(lease, "Run trace exceeds the DynamoDB prototype limit")
        return self._finish(lease, state=state, trace=trace)

    def fail(self, lease: Lease, error: str) -> bool:
        return self._finish(lease, error=error)

    def _finish(self, lease: Lease, *, state: dict | None = None, trace: str | None = None,
                error: str | None = None) -> bool:
        job = self._get(lease.event_id, f"RUN#{lease.id}")
        event = self._get(lease.event_id)
        if job is None or event is None or event["revision"] != lease.revision or event["active_run"] != lease.id:
            return False
        now = int(self._clock())
        staged = {key: value for key, value in job.items() if key not in {"lease_token", "lease_until"}}
        staged.update({"status": "failed", "error": error} if error else {"status": "succeeded", "trace": trace})
        actions = [self._put(
            staged, "#status = :running AND lease_token = :lease AND lease_until > :now AND #rev = :revision",
            names={"#status": "status", "#rev": "revision"},
            values={":running": "running", ":lease": lease.token, ":now": now, ":revision": lease.revision},
        )]
        if state is None:
            actions.append(self._check_event(event))
        else:
            actions.extend((self._put(state), self._replace_event(event, {
                **event, "checkpoint": state["SK"], "published_revision": lease.revision,
            })))
        return self._transact(*actions)
