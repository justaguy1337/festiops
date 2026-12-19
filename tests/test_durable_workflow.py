from contextlib import closing
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock

from fastapi.testclient import TestClient

from festiops.api import create_app
from festiops.demo import build_event
from festiops.store import Conflict, EventStore, NotFound
from festiops.worker import work_once
from synapse.planner import TaskDraft, WorkflowDraft


class DurableWorkflowTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "events.db"

    def test_run_history_is_scoped_and_legacy_rows_migrate_without_inventing_snapshots(self):
        store = EventStore(self.path)
        event = store.create_event("owner", "Original", 120, 20, 50_000)["id"]
        initial = store.start_plan("owner", event)["job_id"]
        self.assertEqual(store.run_history("owner", event)["runs"][0]["status"], "pending")
        self.assertTrue(work_once(store))
        with closing(sqlite3.connect(self.path)) as db, db:
            for column in ("trigger", "source", "published_plan"):
                db.execute(f"ALTER TABLE runs DROP COLUMN {column}")
        store = EventStore(self.path)
        repair = store.update_stock("owner", event, update_id="repair", fact_id="catalog/mug",
                                    expected_version=1, new_value=15, source="Vendor notice")["job_id"]
        self.assertTrue(work_once(store))
        history = store.run_history("owner", event)
        self.assertEqual([run["id"] for run in history["runs"]], [repair, initial])
        self.assertEqual(history["runs"][0]["source"], "Vendor notice")
        self.assertIsNone(history["runs"][1]["trigger"])
        comparison = store.compare_runs("owner", event, initial, repair)
        self.assertIsNone(comparison["before"]["outputs"])
        self.assertIsNone(comparison["changed"])
        other = store.create_event("owner", "Other", 120, 20, 50_000)["id"]
        with self.assertRaises(NotFound):
            store.compare_runs("owner", other, initial, repair)
        with self.assertRaises(NotFound):
            store.run_history("another owner", event)

    def test_published_comparison_survives_reopen_and_failed_repair(self):
        store = EventStore(self.path)
        event = store.create_event("owner", "Original", 120, 20, 50_000)["id"]
        initial = store.start_plan("owner", event)["job_id"]
        work_once(store)
        repair = store.cancel_venue("owner", event, update_id="first", venue_id="auditorium",
                                    expected_revision=1, source="Venue notice")["job_id"]
        work_once(store)
        failed = store.cancel_venue("owner", event, update_id="second", venue_id="community-hall",
                                    expected_revision=2, source="Venue notice")["job_id"]
        work_once(store)
        store = EventStore(self.path)
        history = store.run_history("owner", event)
        self.assertEqual(history["published_revision"], 2)
        self.assertEqual([row["status"] for row in history["runs"]], ["failed", "succeeded", "succeeded"])
        self.assertFalse(history["runs"][0]["snapshot_available"])
        self.assertIn("Seminar room seats 90", history["runs"][0]["error"])
        comparison = store.compare_runs("owner", event, initial, repair)
        self.assertEqual(comparison["before"]["outputs"]["venue"]["name"], "College auditorium")
        self.assertEqual(comparison["after"]["outputs"]["venue"]["name"], "Community hall")
        self.assertEqual(comparison["changed"], ["budget", "schedule", "venue"])
        with self.assertRaises(Conflict):
            store.compare_runs("owner", event, repair, failed)

    def test_volunteer_cancellation_updates_roster_gifts_and_duties_without_rerunning_venue(self):
        with TestClient(create_app(self.path)) as api:
            event = api.post("/events", json={"name": "Roster test", "attendees": 120, "volunteer_count": 20,
                                               "budget_inr": 50_000}).json()
            path = f"/events/{event['id']}"
            api.post(f"{path}/plan")
            self.assertTrue(work_once(EventStore(self.path)))
            original = api.get(f"{path}/plan").json()["decisions"]
            duties = original["schedule"]["result"]["duties"]
            departing = duties[0]["volunteer_id"]
            body = {"update_id": "volunteer-out", "volunteer_id": departing,
                    "expected_revision": 1, "source": "volunteer notice"}
            submitted = api.post(f"{path}/volunteer-cancellations", json=body)
            self.assertEqual(submitted.status_code, 202)
            job = submitted.json()["job_id"]
            self.assertEqual(api.post(f"{path}/volunteer-cancellations", json=body).json()["job_id"], job)
            self.assertEqual(api.post(f"{path}/volunteer-cancellations", json={**body, "update_id": "late"}).status_code, 409)
            self.assertTrue(work_once(EventStore(self.path)))

            repaired = api.get(f"{path}/plan").json()
            self.assertTrue(repaired["current"])
            self.assertEqual(repaired["event"]["attendees"], 120)
            self.assertEqual(len(repaired["volunteer_ids"]), 19)
            self.assertNotIn(departing, repaired["volunteer_ids"])
            decisions = repaired["decisions"]
            self.assertEqual(decisions["venue"], original["venue"])
            for before, after in zip(duties, decisions["schedule"]["result"]["duties"], strict=True):
                self.assertNotEqual(after["volunteer_id"], departing)
                if before["volunteer_id"] != departing:
                    self.assertEqual(before, after)
            self.assertEqual(decisions["budget"]["result"]["total_inr"], 44_750)
            self.assertEqual(decisions["fulfilment"]["result"]["assignments"], [
                item for item in original["fulfilment"]["result"]["assignments"] if item["recipient_id"] != departing
            ])
            trace = api.get(f"/runs/{job}/trace").json()
            self.assertCountEqual(trace["executed"], ["allocation", "schedule", "budget", "fulfilment"])
            self.assertEqual(trace["reused"], ["venue"])

    def test_venue_cancellation_moves_only_affected_decisions_and_preserves_last_valid_plan(self):
        with TestClient(create_app(self.path)) as api:
            event = api.post("/events", json={"name": "Venue test", "attendees": 120,
                                               "volunteer_count": 20, "budget_inr": 50_000}).json()
            path = f"/events/{event['id']}"
            api.post(f"{path}/plan")
            self.assertTrue(work_once(EventStore(self.path)))
            original = api.get(f"{path}/plan").json()["decisions"]
            cancellation = {"update_id": "primary-cancelled", "venue_id": "auditorium",
                            "expected_revision": 1, "source": "venue cancellation notice"}
            first = api.post(f"{path}/venue-cancellations", json=cancellation)
            self.assertEqual(first.status_code, 202)
            run_id = first.json()["job_id"]
            self.assertEqual(api.post(f"{path}/venue-cancellations", json=cancellation).json()["job_id"], run_id)
            stale = api.post(f"{path}/venue-cancellations", json={**cancellation, "update_id": "stale"})
            self.assertEqual(stale.status_code, 409)
            self.assertTrue(work_once(EventStore(self.path)))

            repaired = api.get(f"{path}/plan").json()
            self.assertTrue(repaired["current"])
            self.assertEqual(repaired["decisions"]["venue"]["result"]["capacity"], 130)
            self.assertEqual(repaired["decisions"]["schedule"]["result"]["venue"], "Community hall")
            self.assertEqual(repaired["decisions"]["budget"]["result"]["total_inr"], 46_500)
            self.assertEqual(repaired["decisions"]["allocation"], original["allocation"])
            self.assertEqual(repaired["decisions"]["fulfilment"], original["fulfilment"])
            trace = api.get(f"/runs/{run_id}/trace").json()
            self.assertCountEqual(trace["executed"], ["venue", "schedule", "budget"])
            self.assertCountEqual(trace["reused"], ["allocation", "fulfilment"])

            second = api.post(f"{path}/venue-cancellations", json={
                **cancellation, "update_id": "backup-cancelled", "venue_id": "community-hall", "expected_revision": 2,
            })
            self.assertEqual(second.status_code, 202)
            self.assertTrue(work_once(EventStore(self.path)))
            failed = api.get(f"/runs/{second.json()['job_id']}").json()
            self.assertEqual(failed["status"], "failed")
            self.assertIn("No available venue can fit 120 attendees. Seminar room seats 90.", failed["error"])
            last_plan = api.get(f"{path}/plan").json()
            self.assertFalse(last_plan["current"])
            self.assertEqual(last_plan["event"]["published_revision"], 2)
            self.assertEqual(last_plan["decisions"], repaired["decisions"])

    def test_model_dag_is_bound_to_templates_and_reused_after_restart(self):
        store = EventStore(self.path)
        event = store.create_event("owner", "Christmas", 120, 20, 50_000,
                                   goal="Plan the celebration and draft a guest brief")["id"]
        initial_id = store.start_plan("owner", event)["job_id"]
        draft = Mock(return_value=WorkflowDraft(tasks=[
            TaskDraft(task_id="venue", depends_on=[]),
            TaskDraft(task_id="allocation", depends_on=[]),
            TaskDraft(task_id="schedule", depends_on=["venue"]),
            TaskDraft(task_id="budget", depends_on=["allocation", "venue", "schedule"]),
            TaskDraft(task_id="fulfilment", depends_on=["allocation"]),
            TaskDraft(task_id="guest_brief", depends_on=["schedule", "budget", "fulfilment"]),
        ]))
        self.assertTrue(work_once(store, planner=draft))
        self.assertEqual(store.run("owner", initial_id)["status"], "succeeded")
        self.assertEqual(draft.call_args.args[1]["goal"], "Plan the celebration and draft a guest brief")
        restarted = EventStore(self.path)
        restarted.update_stock("owner", event, update_id="stock-2", fact_id="catalog/mug",
                               expected_version=1, new_value=15, source="vendor")
        self.assertTrue(work_once(restarted))
        _, engine = restarted.event_engine("owner", event)
        self.assertEqual(engine.decision_history("guest_brief")[-1].version, 2)
        self.assertEqual(engine.decision_history("guest_brief")[-1].result["status"], "draft")
        draft.assert_called_once()

    def test_model_dag_cannot_remove_required_tasks(self):
        store = EventStore(self.path)
        event = store.create_event("owner", "Christmas", 120, 20, 50_000, goal="Plan it")["id"]
        run_id = store.start_plan("owner", event)["job_id"]
        planner = Mock(return_value=WorkflowDraft(tasks=[TaskDraft(task_id="venue", depends_on=[])]))
        self.assertTrue(work_once(store, planner=planner))
        self.assertEqual(store.run("owner", run_id)["status"], "failed")
        self.assertIsNone(store.event("owner", event)["published_revision"])

    def test_api_preserves_fact_versions_and_repairs_after_restart(self):
        with TestClient(create_app(self.path)) as api:
            response = api.post("/events", json={
                "name": "Christmas celebration", "attendees": 120,
                "volunteer_count": 20, "budget_inr": 50_000,
            })
            self.assertEqual(response.status_code, 201)
            path = f"/events/{response.json()['id']}"
            queued = api.post(f"{path}/plan")
            self.assertEqual(queued.status_code, 202)
            initial_id = queued.json()["job_id"]
            self.assertEqual(api.post(f"{path}/plan").json()["job_id"], initial_id)
        self.assertTrue(work_once(EventStore(self.path)))

        update = {"update_id": "supplier-002", "entity_id": "mug", "fact_id": "catalog/mug",
                  "expected_version": 1, "new_value": 15, "source": "vendor confirmation"}
        with TestClient(create_app(self.path)) as api:
            initial = api.get(f"{path}/plan").json()
            self.assertTrue(initial["current"])
            self.assertEqual(initial["decisions"]["budget"]["result"]["total_inr"], 45_000)
            self.assertEqual(api.post(f"/runs/{initial_id}/approve").status_code, 200)
            repair = api.post(f"{path}/updates", json=update)
            self.assertEqual(repair.status_code, 202)
            repair_id = repair.json()["job_id"]
            self.assertEqual(api.post(f"{path}/updates", json=update).json()["job_id"], repair_id)
            self.assertEqual(api.post(f"{path}/updates", json={**update, "new_value": 14}).status_code, 409)
            self.assertEqual(api.post(f"{path}/updates", json={**update, "update_id": "late"}).status_code, 409)
            self.assertEqual(api.post(f"{path}/updates", json={**update, "new_value": -1}).status_code, 422)
            self.assertEqual(api.post(f"/runs/{initial_id}/approve").status_code, 409)
            pending = api.get(f"{path}/plan").json()
            self.assertFalse(pending["current"])
            self.assertCountEqual(pending["stale"], ["allocation", "budget", "fulfilment"])
            self.assertEqual(pending["decisions"]["budget"]["result"]["total_inr"], 45_000)

        self.assertTrue(work_once(EventStore(self.path)))
        self.assertFalse(work_once(EventStore(self.path)))
        with TestClient(create_app(self.path)) as api:
            plan = api.get(f"{path}/plan").json()
            self.assertTrue(plan["current"])
            self.assertEqual(plan["decisions"]["budget"]["result"]["total_inr"], 45_250)
            self.assertEqual(plan["decisions"]["venue"]["version"], 1)
            self.assertEqual(api.get(f"/runs/{repair_id}/trace").json()["reused"], ["venue", "schedule"])
            self.assertEqual(api.get(f"/runs/{repair_id}").json()["attempts"], 1)
            gifts = api.get(f"{path}/gifts").json()
            self.assertEqual([item["quantity"] for item in gifts["allocation"]["result"]], [15, 5])
            self.assertTrue(api.get(f"{path}/graph").json()["contracts"])
        _, engine = EventStore(self.path).event_engine("local-organiser", initial["event"]["id"])
        self.assertEqual([fact.version for fact in engine.fact_history("catalog/mug")], [1, 2])
        self.assertEqual(engine.fact_history("catalog/mug")[-1].source, "vendor confirmation")

    def test_revision_and_reclaimed_lease_fence_workers(self):
        now = 10.0
        store = EventStore(self.path, clock=lambda: now)
        event = store.create_event("owner", "Christmas", 120, 20, 50_000)["id"]
        first = store.start_plan("owner", event)["job_id"]
        lease = store.claim(lease_seconds=1)
        old_engine = build_event(state=lease.state)
        old_run = old_engine.run()
        now += 1
        successor = store.claim(lease_seconds=10)
        self.assertEqual(successor.id, first)
        self.assertFalse(store.complete(lease, old_engine, old_run))
        self.assertFalse(store.fail(lease, "Expired attempt"))
        running = store.run_history("owner", event)["runs"][0]
        self.assertEqual(running["status"], "running")
        self.assertFalse(running["snapshot_available"])

        repair = store.update_stock("owner", event, update_id="stock-2", fact_id="catalog/mug",
                                    expected_version=1, new_value=15, source="vendor")
        self.assertFalse(store.complete(successor, old_engine, old_run))
        pending, superseded = store.run_history("owner", event)["runs"]
        self.assertEqual(pending["id"], repair["job_id"])
        self.assertEqual(pending["status"], "pending")
        self.assertEqual(superseded["id"], first)
        self.assertEqual(superseded["status"], "superseded")
        self.assertFalse(superseded["snapshot_available"])
        with self.assertRaises(NotFound):
            store.run("someone-else", repair["job_id"])
        self.assertTrue(work_once(store))
        meta, engine = store.event_engine("owner", event)
        self.assertEqual(meta["published_revision"], 2)
        self.assertEqual(engine.decision_history("budget")[-1].result["total_inr"], 45_250)

    def test_failed_job_keeps_last_plan_and_retry_uses_new_run_id(self):
        store = EventStore(self.path)
        event = store.create_event("owner", "Christmas", 120, 20, 50_000)["id"]
        store.start_plan("owner", event)
        work_once(store)
        update = store.update_stock("owner", event, update_id="out", fact_id="catalog/mug",
                                    expected_version=1, new_value=0, source="vendor")
        self.assertTrue(work_once(store))
        failed = update["job_id"]
        self.assertEqual(store.run("owner", failed)["status"], "failed")
        self.assertEqual(store.event("owner", event)["published_revision"], 1)
        retry = store.retry("owner", failed)
        self.assertNotEqual(retry["job_id"], failed)
        self.assertEqual(retry["project_revision"], 2)
