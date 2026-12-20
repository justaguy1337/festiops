from pathlib import Path
from contextlib import closing
import sqlite3
from tempfile import TemporaryDirectory
import unittest

from fastapi.testclient import TestClient

from festiops.api import create_app
from festiops.store import EventStore
from festiops.worker import work_once

EVENT = {"name": "Spring fest", "attendees": 120, "volunteer_count": 20, "budget_inr": 50_000}


class EventManagementTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "events.sqlite3"
        self.api = TestClient(create_app(self.path))

    def planned(self, **overrides) -> str:
        event = self.api.post("/events", json={**EVENT, **overrides}).json()["id"]
        self.api.post(f"/events/{event}/plan")
        self.work()
        return event

    def work(self):
        self.assertTrue(work_once(EventStore(self.path)))

    def detail_edit(self, event: str, update_id: str, **values):
        revision = self.api.get(f"/events/{event}").json()["revision"]
        return self.api.post(f"/events/{event}/detail-edits", json={
            "update_id": update_id, "expected_revision": revision, "source": "Organiser edit", **values})

    def test_rename_changes_only_the_name(self):
        event = self.planned()
        before = self.api.get(f"/events/{event}").json()
        response = self.api.patch(f"/events/{event}", json={"name": "  Spring fest 2031  "})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["name"], "Spring fest 2031")
        after = self.api.get(f"/events/{event}").json()
        self.assertEqual({**before, "name": "Spring fest 2031"}, after)
        self.assertEqual(len(self.api.get(f"/events/{event}/runs").json()["runs"]), 1)
        self.assertEqual(self.api.patch(f"/events/{event}", json={"name": "   "}).status_code, 422)
        self.assertEqual(self.api.patch("/events/missing", json={"name": "x"}).status_code, 404)

    def test_volunteer_count_grows_and_shrinks_the_roster(self):
        event = self.planned()
        self.assertEqual(self.detail_edit(event, "grow", volunteer_count=22).status_code, 202)
        self.work()
        plan = self.api.get(f"/events/{event}/plan").json()
        self.assertTrue(plan["current"])
        self.assertEqual(plan["event"]["revision"], 2)
        self.assertEqual(plan["volunteer_ids"][-2:], ["volunteer-021", "volunteer-022"])
        self.assertEqual(len(self.api.get(f"/events/{event}/gifts").json()["recipients"]), 22)

        self.assertEqual(self.detail_edit(event, "shrink", volunteer_count=18).status_code, 202)
        self.work()
        self.assertEqual(len(self.api.get(f"/events/{event}/plan").json()["volunteer_ids"]), 18)

        too_many = self.detail_edit(event, "too-many", volunteer_count=121)
        self.assertEqual(too_many.status_code, 422)
        small = self.planned(attendees=10, volunteer_count=5)
        self.assertEqual(self.detail_edit(small, "over", volunteer_count=11).status_code, 409)

    def test_unchanged_details_do_not_enqueue_a_run(self):
        event = self.planned()
        response = self.detail_edit(event, "same", volunteer_count=20)
        self.assertEqual(response.status_code, 202)
        self.assertEqual(self.api.get(f"/events/{event}").json()["revision"], 1)

    def test_event_date_change_reruns_schedule_and_releases_old_bookings(self):
        event = self.planned(event_date="2031-03-01")
        self.assertEqual(self.bookings(event), 5)
        self.assertEqual(self.detail_edit(event, "move", event_date="2031-03-08").status_code, 202)
        self.assertEqual(self.bookings(event), 0)
        self.work()
        detail = self.api.get(f"/events/{event}").json()
        self.assertEqual((detail["event_date"], detail["published_revision"]), ("2031-03-08", 2))
        self.assertEqual(self.bookings(event), 5)

        self.assertEqual(self.detail_edit(event, "clear", event_date=None).status_code, 202)
        self.work()
        self.assertIsNone(self.api.get(f"/events/{event}").json()["event_date"])
        self.assertEqual(self.bookings(event), 0)
        bad = self.detail_edit(event, "bad", event_date="2031-13-40")
        self.assertEqual(bad.status_code, 422)

    def test_detail_edit_requires_the_current_revision(self):
        event = self.planned()
        stale = self.api.post(f"/events/{event}/detail-edits", json={
            "update_id": "stale", "expected_revision": 9, "source": "Organiser edit", "volunteer_count": 21})
        self.assertEqual(stale.status_code, 409)
        empty = self.detail_edit(event, "empty")
        self.assertEqual(empty.status_code, 422)

    def test_delete_removes_the_event_and_frees_its_bookings(self):
        event = self.planned(event_date="2031-03-01")
        self.assertEqual(self.api.delete(f"/events/{event}").status_code, 204)
        self.assertEqual(self.api.get(f"/events/{event}").status_code, 404)
        self.assertEqual(self.api.get("/events").json(), [])
        with closing(sqlite3.connect(self.path)) as db:
            for table in ("runs", "updates", "bookings"):
                self.assertEqual(db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0], 0, table)
        self.assertEqual(self.api.delete(f"/events/{event}").status_code, 404)

    def test_delete_is_refused_while_a_job_is_queued(self):
        event = self.api.post("/events", json=EVENT).json()["id"]
        job = self.api.post(f"/events/{event}/plan").json()["job_id"]
        refused = self.api.delete(f"/events/{event}")
        self.assertEqual(refused.status_code, 409)
        self.assertIn("Cancel the running job first", refused.json()["detail"])
        self.api.post(f"/runs/{job}/cancel")
        self.assertEqual(self.api.delete(f"/events/{event}").status_code, 204)

    def bookings(self, event: str) -> int:
        with closing(sqlite3.connect(self.path)) as db:
            return db.execute("SELECT COUNT(*) FROM bookings WHERE event_id = ?", (event,)).fetchone()[0]


if __name__ == "__main__":
    unittest.main()
