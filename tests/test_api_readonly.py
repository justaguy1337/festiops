from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from fastapi.testclient import TestClient

from festiops.api import create_app
from festiops.demo import event_agents
from festiops.store import EventStore
from festiops.worker import work_once


class ReadOnlyApiTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "events.db"
        self.api = TestClient(create_app(self.path))
        self.addCleanup(self.api.close)

    def sample_event(self):
        event = self.api.post("/events", json={"name": "Sample", "attendees": 120, "volunteer_count": 20,
                                               "budget_inr": 50_000}).json()["id"]
        self.assertEqual(self.api.post(f"/events/{event}/plan").status_code, 202)
        self.assertTrue(work_once(EventStore(self.path)))
        return event

    def test_registry_matches_build_event(self):
        data = self.api.get("/registry").json()
        agents = {agent["id"]: agent for agent in data["agents"]}
        self.assertEqual(set(agents), {agent.id for agent in event_agents()})
        self.assertEqual(agents["gift_allocator"]["tasks"], ["allocation"])
        self.assertIn("select_venue", agents["venue_planner"]["capabilities"])
        self.assertEqual(agents["venue_planner"]["tasks"], ["venue"])
        self.assertEqual({task["id"] for task in data["tasks"]},
                         {"venue", "schedule", "allocation", "budget", "fulfilment"})

    def test_graph_batches_follow_dependencies(self):
        graph = self.api.get(f"/events/{self.sample_event()}/graph").json()
        batches = graph["batches"]
        self.assertTrue({"venue", "allocation"} <= set(batches[0]))
        ids = [task_id for batch in batches for task_id in batch]
        self.assertCountEqual(ids, [task["id"] for task in graph["tasks"]])
        index = {task_id: i for i, batch in enumerate(batches) for task_id in batch}
        for task in graph["tasks"]:
            for dependency in task["depends_on"]:
                self.assertLess(index[dependency], index[task["id"]])

    def test_gifts_lists_recipients_and_pickup(self):
        gifts = self.api.get(f"/events/{self.sample_event()}/gifts").json()
        self.assertEqual(len(gifts["recipients"]), 20)
        for recipient in gifts["recipients"]:
            self.assertEqual(set(recipient), {"id", "preferred_skus", "excluded_skus", "max_unit_price_inr"})
        self.assertEqual(gifts["pickup"], "17:00 at the welcome desk")

    def test_readonly_routes_reject_writes(self):
        self.assertEqual(self.api.post("/registry").status_code, 405)


if __name__ == "__main__":
    unittest.main()
