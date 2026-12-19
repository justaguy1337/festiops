from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
import unittest

from fastapi.testclient import TestClient

from festiops.api import create_app
from festiops.demo import build_event
from festiops.store import EventStore
from festiops.worker import work_once
from synapse import Agent, Engine, Task
from synapse.engine import ExecutionStopped, TaskDeadlineExceeded


class LocalCompletionTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "events.sqlite3"

    def test_joint_allocation_publishes_compatible_mix_and_retains_it_after_failure(self):
        with TestClient(create_app(self.path)) as api:
            data = {"name": "Joint allocation", "attendees": 120, "volunteer_count": 2, "budget_inr": 50_000,
                    "recipients": [{"id": "a", "excluded_skus": ["mug", "bottle"]},
                                   {"id": "b", "max_unit_price_inr": 250}]}
            event = api.post("/events", json=data).json()["id"]
            path = f"/events/{event}"
            job = api.post(f"{path}/plan").json()["job_id"]
            work_once(EventStore(self.path))
            self.assertEqual(api.get(f"/runs/{job}").json()["status"], "succeeded")
            gifts = api.get(f"{path}/gifts").json()
            self.assertEqual(gifts["allocation"]["result"], [
                {"sku": "mug", "quantity": 1, "unit_price": 250},
                {"sku": "notebook", "quantity": 1, "unit_price": 300},
            ])
            self.assertEqual(gifts["fulfilment"]["result"]["assignments"], [
                {"recipient_id": "a", "sku": "notebook"}, {"recipient_id": "b", "sku": "mug"},
            ])
            self.assertEqual(api.get(f"{path}/plan").json()["decisions"]["budget"]["result"]["total_inr"], 40_550)
            change = {"update_id": "out", "entity_id": "notebook", "fact_id": "catalog/notebook",
                      "expected_version": 1, "new_value": 0, "source": "vendor"}
            failed = api.post(f"{path}/updates", json=change).json()["job_id"]
            work_once(EventStore(self.path))
            self.assertIn("No compatible assignment", api.get(f"/runs/{failed}").json()["error"])
            self.assertEqual(api.get(f"{path}/plan").json()["event"]["published_revision"], 1)
            self.assertEqual(api.get(f"{path}/gifts").json()["fulfilment"], gifts["fulfilment"])

    def test_slot_edits_are_versioned_and_historical_evidence_keeps_old_values(self):
        with TestClient(create_app(self.path)) as api:
            event = api.post("/events", json={"name": "Slots", "attendees": 120, "volunteer_count": 20,
                                             "budget_inr": 50_000}).json()["id"]
            path = f"/events/{event}"
            first = api.post(f"{path}/plan").json()["job_id"]
            work_once(EventStore(self.path))
            body = {"update_id": "dinner", "activity": "Dinner service", "start": "19:00", "end": "20:00",
                    "expected_revision": 1, "source": "Venue timetable"}
            repair = api.post(f"{path}/schedule-edits", json=body).json()["job_id"]
            self.assertEqual(api.post(f"{path}/schedule-edits", json=body).json()["job_id"], repair)
            self.assertEqual(api.post(f"{path}/schedule-edits", json={**body, "update_id": "stale"}).status_code, 409)
            work_once(EventStore(self.path))
            trace = api.get(f"/runs/{repair}/trace").json()
            self.assertCountEqual(trace["executed"], ["schedule", "budget"])
            self.assertCountEqual(trace["reused"], ["venue", "allocation", "fulfilment"])
            api.post(f"{path}/schedule-edits", json={**body, "update_id": "later", "start": "19:15",
                                                    "expected_revision": 2, "source": "Caterer timetable"})
            work_once(EventStore(self.path))
            reloaded = TestClient(create_app(self.path))
            historical = reloaded.get(f"{path}/runs/{repair}/evidence/schedule").json()
            slot = next(item["fact"] for item in historical["facts"] if item["id"] == "schedule_slots")
            self.assertEqual(slot["source"], "Venue timetable")
            self.assertEqual(slot["value"]["Dinner service"], [1140, 1200])
            original = reloaded.get(f"{path}/runs/{first}/evidence/schedule").json()
            self.assertEqual(original["decision"]["result"]["logistics"]["vendor"]["start"], "18:30")

    def test_only_one_concurrent_event_books_shared_resources_and_failed_edit_keeps_bookings(self):
        store = EventStore(self.path)
        events = [store.create_event("owner", name, 120, 20, 50_000, event_date="2030-01-01")["id"]
                  for name in ("Alpha", "Beta")]
        jobs = [store.start_plan("owner", event)["job_id"] for event in events]
        leases = [store.claim(), store.claim()]

        def publish(lease):
            engine = build_event(state=lease.state)
            return EventStore(self.path).complete(lease, engine, engine.run())

        with ThreadPoolExecutor(max_workers=2) as workers:
            self.assertEqual(list(workers.map(publish, leases)), [True, True])
        results = [store.run("owner", job) for job in jobs]
        self.assertCountEqual([row["status"] for row in results], ["succeeded", "failed"])
        winner, loser = sorted(results, key=lambda row: row["status"] != "succeeded")
        self.assertIn("booked by another event", loser["error"])
        event = winner["event_id"]
        bad_edit = store.edit_slot("owner", event, update_id="late", activity="Dinner service", start="22:01",
                                   end="22:30", expected_revision=1, source="venue")["job_id"]
        work_once(store)
        self.assertEqual(store.run("owner", bad_edit)["status"], "failed")
        self.assertEqual(store.event("owner", event)["published_revision"], 1)
        retry = store.retry("owner", loser["id"])["job_id"]
        work_once(EventStore(self.path))
        self.assertEqual(store.run("owner", retry)["status"], "failed")
        self.assertIsNone(store.event("owner", loser["event_id"])["published_revision"])

    def test_checkpoint_survives_reclaim_and_cancelled_worker_cannot_publish(self):
        now = 10.0
        store = EventStore(self.path, clock=lambda: now)
        event = store.create_event("owner", "Checkpoint", 120, 20, 50_000)["id"]
        job = store.start_plan("owner", event)["job_id"]
        lease = store.claim(lease_seconds=1)
        old_engine = build_event(state=lease.state, max_workers=2)

        def checkpoint_then_stop(staged):
            store.save_staged(lease, staged)
            raise ExecutionStopped("Worker interrupted")

        with self.assertRaises(ExecutionStopped):
            old_engine.run(save=checkpoint_then_stop, on_dispatch=lambda tasks: store.record_dispatch(lease, tasks))
        self.assertCountEqual(store.run("owner", job)["dispatched_tasks"], ["venue", "allocation"])
        now += 1
        reopened = EventStore(self.path, clock=lambda: now)
        next_lease = reopened.claim()
        self.assertFalse(reopened.lease_active(lease))
        self.assertCountEqual(next_lease.staged, ["venue", "allocation"])
        candidate = build_event(state=next_lease.state)
        result = candidate.run(resume=next_lease.staged)
        self.assertCountEqual(result.resumed, ["venue", "allocation"])
        reopened.cancel_run("owner", job)
        self.assertFalse(reopened.complete(next_lease, candidate, result))
        self.assertIsNone(reopened.event("owner", event)["published_revision"])
        retry = reopened.retry("owner", job)["job_id"]
        work_once(reopened)
        self.assertCountEqual(reopened.run("owner", retry)["trace"]["resumed"], ["venue", "allocation"])
        self.assertEqual(reopened.run("owner", retry)["status"], "succeeded")

    def test_new_shared_bookings_invalidate_old_worker_checkpoints(self):
        now = 10.0
        store = EventStore(self.path, clock=lambda: now)
        first, second = [store.create_event("owner", name, 120, 20, 50_000, event_date="2030-01-01")["id"]
                         for name in ("First", "Second")]
        store.start_plan("owner", first)
        store.start_plan("owner", second)
        lease = store.claim(lease_seconds=1)
        engine = build_event(state=lease.state)
        engine.run(save=lambda staged: store.save_staged(lease, staged))
        self.assertTrue(work_once(store))
        now += 1
        reclaimed = store.claim()
        self.assertEqual(reclaimed.id, lease.id)
        self.assertNotEqual(reclaimed.input_key, lease.input_key)
        self.assertEqual(reclaimed.staged, {})

    def test_expired_task_cannot_apply_late_output_and_route_enforces_allowlist(self):
        unblock = Event()
        self.addCleanup(unblock.set)

        def slow(_):
            unblock.wait(2)
            return "late"

        engine = Engine([Task("check", "verify", allowed_agents=frozenset({"approved"}))], [
            Agent("unapproved", frozenset({"verify"}), lambda _: "wrong", priority=100),
            Agent("approved", frozenset({"verify"}), slow),
        ])
        with self.assertRaisesRegex(TaskDeadlineExceeded, "Task check"):
            engine.run(task_timeout=0.02)
        unblock.set()
        self.assertEqual(engine.plan().decisions, {})
        engine.run()
        self.assertEqual(engine.plan().decisions["check"].contract.agent_id, "approved")
