from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from fastapi.testclient import TestClient
from festiops.api import create_app
from festiops.evaluate import evaluate
from festiops.store import EventStore
from festiops.worker import work_once


class DeadlineTests(TestCase):
    def test_local_goal_and_gift_edits(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "events.db"
            with TestClient(create_app(path)) as api:
                event = api.post("/events", json={"name":"Christmas", "attendees":120, "volunteer_count":20,
                    "budget_inr":50000, "goal":"Plan a Christmas celebration for 120 attendees and draft a guest brief"}).json()["id"]
                prefix = f"/events/{event}"
                job = api.post(prefix + "/plan").json()["job_id"]
                work_once(EventStore(path))
                self.assertEqual(api.get("/runs/" + job).json()["status"], "succeeded")
                self.assertIn("guest_brief", api.get(prefix + "/plan").json()["decisions"])
                response = api.post(prefix + "/gift-prices", json={"update_id":"price","fact_id":"catalog/mug",
                    "expected_version":1, "unit_price":260, "source":"vendor"})
                self.assertEqual(response.status_code, 202)
                work_once(EventStore(path))
                self.assertEqual(api.get(prefix + "/plan").json()["decisions"]["budget"]["result"]["gift_cost_inr"], 5200)
                recipient = api.get(prefix + "/gifts").json()["recipients"][0]
                recipient["excluded_skus"] = ["mug"]
                response = api.post(prefix + "/recipients", json={"update_id":"profile","expected_revision":2,
                    "recipient":recipient, "source":"organiser"})
                self.assertEqual(response.status_code, 202)
                work_once(EventStore(path))
                self.assertIn("guest_brief", api.get(prefix + "/plan").json()["decisions"])
                self.assertEqual(api.get(prefix + "/gifts").json()["recipients"][0]["excluded_skus"], ["mug"])

    def test_unsupported_goal_is_actionable(self):
        with TemporaryDirectory() as folder:
            store = EventStore(Path(folder) / "events.db")
            event = store.create_event("owner", "Christmas", 120, 20, 50000,
                                       goal="Plan a Christmas celebration for 200 attendees")["id"]
            job = store.start_plan("owner", event)["job_id"]
            work_once(store)
            self.assertIn("differs", store.run("owner", job)["error"])

    def test_master_plan_has_twenty_passed_scenarios(self):
        report = evaluate()
        self.assertEqual(len(report["master_plan_coverage"]), 20)
        self.assertTrue(all(item["passed"] for item in report["master_plan_coverage"]))
