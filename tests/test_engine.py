import unittest
from threading import Barrier

from festiops.demo import build_event, record_mug_stock
from synapse import Agent, Engine, Relation, SnapshotConflict, Task


class EngineTests(unittest.TestCase):
    def test_parallel_batches_wait_for_upstream_results_and_commit_together(self):
        both_started = Barrier(2, timeout=2)

        def propose(context):
            both_started.wait()
            return context.contract.task_id

        engine = Engine([
            Task("venue", "independent"), Task("gift", "independent"),
            Task("verify", "review", depends_on=("venue", "gift")),
        ], [
            Agent("independent", frozenset({"independent"}), propose),
            Agent("review", frozenset({"review"}), lambda context: sorted(context.decisions)),
        ], max_workers=2)
        result = engine.run()
        self.assertEqual(result.executed, ("venue", "gift", "verify"))
        self.assertEqual(engine.decision_history("verify")[-1].result, ["gift", "venue"])

    def test_harmless_stock_change_refreshes_contract_without_rerunning_dependents(self):
        engine = build_event()
        engine.run()
        record_mug_stock(engine, 25)
        self.assertCountEqual(engine.stale_tasks(), ("allocation", "budget", "fulfilment"))

        repair = engine.run()
        self.assertEqual(repair.executed, ())
        self.assertEqual(repair.revalidated, ("allocation",))
        self.assertEqual(engine.stale_tasks(), ())
        first, second = engine.decision_history("allocation")
        self.assertEqual(first.version, second.version)
        self.assertEqual(second.contract_revision, first.contract_revision + 1)
        self.assertEqual(dict(second.contract.fact_versions)["catalog/mug"], 2)
        self.assertEqual(first.result, second.result)
        self.assertEqual(len(engine.decision_history("budget")), 1)

    def test_stock_disruption_repairs_only_the_dependent_branch(self):
        engine = build_event()
        engine.run()
        record_mug_stock(engine, 15)

        self.assertCountEqual(engine.stale_tasks(), ("allocation", "budget", "fulfilment"))
        repair = engine.run()
        self.assertCountEqual(repair.executed, ("allocation", "budget", "fulfilment"))
        self.assertEqual(repair.reused, ("venue", "schedule"))
        self.assertEqual(engine.run().executed, ())
        before, after = engine.decision_history("allocation")
        self.assertEqual([item["quantity"] for item in before.result], [20])
        self.assertEqual([item["quantity"] for item in after.result], [15, 5])
        self.assertEqual(dict(after.contract.fact_versions)["catalog/mug"], 2)
        self.assertEqual(engine.decision_history("budget")[-1].result["total_inr"], 45_250)
        self.assertEqual([item.value["in_stock"] for item in engine.fact_history("catalog/mug")], [20, 15])
        self.assertEqual(len(engine.decision_history("schedule")), 1)
        assignments = engine.decision_history("fulfilment")[-1].result["assignments"]
        self.assertEqual(len({row["recipient_id"] for row in assignments}), 20)
        self.assertEqual([row["sku"] for row in assignments], ["mug"] * 15 + ["notebook"] * 5)

    def test_invalid_recipient_deadline_and_venue_cannot_publish_a_plan(self):
        cases = (
            ("recipients", [{"id": "one", "excluded_skus": ["mug", "notebook", "bottle"]}], "No compatible assignment"),
            ("gift_ready_times", {"mug": "17:30"}, "pickup deadline"),
            ("attendees", 151, "No available venue can fit 151 attendees"),
        )
        for fact_id, value, error in cases:
            with self.subTest(fact_id=fact_id):
                engine = build_event(volunteer_count=1)
                engine.record_fact(fact_id, "event", value, "organiser")
                with self.assertRaisesRegex(ValueError, error):
                    engine.run()
                self.assertEqual(engine.decision_history("allocation"), ())

    def test_recipient_preference_and_price_limit_are_enforced(self):
        engine = build_event(volunteer_count=2, recipients=[
            {"id": "prefers-notebook", "preferred_skus": ["notebook"]},
            {"id": "lower-price-limit", "max_unit_price_inr": 250},
        ])
        record_mug_stock(engine, 1)
        engine.run()
        self.assertEqual(engine.decision_history("fulfilment")[-1].result["assignments"], [
            {"recipient_id": "prefers-notebook", "sku": "notebook"},
            {"recipient_id": "lower-price-limit", "sku": "mug"},
        ])

    def test_failed_repair_keeps_published_decisions_and_can_be_retried(self):
        engine = build_event()
        engine.run()
        record_mug_stock(engine, 15)
        engine.record_fact("budget_limit", "event", 45_000, "organiser")
        with self.assertRaisesRegex(ValueError, "exceeds budget"):
            engine.run()

        self.assertEqual(len(engine.decision_history("allocation")), 1)
        self.assertEqual(len(engine.decision_history("budget")), 1)
        self.assertIn("allocation", engine.stale_tasks())
        engine.record_fact("budget_limit", "event", 50_000, "organiser")
        self.assertCountEqual(engine.run().executed, ("allocation", "budget", "fulfilment"))
        self.assertEqual(engine.decision_history("allocation")[-1].version, 2)

    def test_concurrent_fact_change_discards_the_staged_run(self):
        def propose(context):
            value = context.facts["stock"].value
            engine.record_fact("stock", "mug", 15, "vendor")
            return value

        engine = Engine(
            [Task("allocate", "gift", required_facts=("stock",))],
            [Agent("allocator", frozenset({"gift"}), propose)],
        )
        engine.record_fact("stock", "mug", 20, "vendor")
        with self.assertRaises(SnapshotConflict):
            engine.run()
        self.assertEqual(engine.decision_history("allocate"), ())
        self.assertEqual(engine.run().executed, ("allocate",))
        decision = engine.decision_history("allocate")[-1]
        self.assertEqual(decision.result, 15)
        self.assertEqual(dict(decision.contract.fact_versions), {"stock": 2})

    def test_graph_query_tracks_new_matches_and_enforces_relation_allowlist(self):
        engine = Engine(
            [Task("scan", "search", entities=("catalog",),
                  relation_kinds=frozenset({"CARRIES"}), hops=1)],
            [Agent("retriever", frozenset({"search"}), lambda context: sorted(context.facts))],
            [Relation("catalog", "CARRIES", "mug"), Relation("catalog", "MANAGED_BY", "vendor"),
             Relation("mug", "CARRIES", "packaging")],
        )
        engine.run()
        engine.record_fact("contact", "vendor", "supplier", "vendor directory")
        engine.record_fact("box", "packaging", 25, "warehouse")
        self.assertEqual(engine.run().executed, ())
        engine.record_fact("stock", "mug", 20, "vendor")
        self.assertEqual(engine.run().executed, ("scan",))
        self.assertEqual(engine.decision_history("scan")[-1].result, ["stock"])

    def test_rejects_invalid_dags_and_routes_by_capability_and_priority(self):
        agents = [
            Agent("fallback", frozenset({"search"}), lambda _: "fallback"),
            Agent("preferred", frozenset({"search"}), lambda _: "preferred", priority=1),
        ]
        with self.assertRaisesRegex(ValueError, "cycle"):
            Engine([Task("one", "search", depends_on=("one",))], agents)
        with self.assertRaisesRegex(ValueError, "Unknown dependencies"):
            Engine([Task("one", "search", depends_on=("missing",))], agents)
        with self.assertRaisesRegex(ValueError, "No agent"):
            Engine([Task("one", "missing")], agents)

        engine = Engine([Task("one", "search")], agents)
        engine.run()
        self.assertEqual(engine.decision_history("one")[-1].contract.agent_id, "preferred")
