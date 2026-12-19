from contextlib import redirect_stderr
from importlib.util import find_spec
import json
import unittest
from io import BytesIO, StringIO
from types import SimpleNamespace
from unittest.mock import Mock, patch

from festiops.demo import build_event, main, record_mug_stock
from festiops.giftchain import SemanticAllocator, Substitute, SubstitutionProposal
from synapse.bedrock import TITAN_EMBEDDINGS_V2, BedrockBackend


class GiftChainTests(unittest.TestCase):
    @unittest.skipUnless(find_spec("botocore"), "Botocore is required for AWS exception tests")
    def test_live_demo_reports_titan_throttling_without_running_chat_agent(self):
        from botocore.exceptions import ClientError

        error = ClientError({"Error": {"Code": "ThrottlingException"},
                             "ResponseMetadata": {"RequestId": "fixture-request"}}, "InvokeModel")
        backend = Mock()
        backend.embed.side_effect = error
        output = StringIO()
        with patch("sys.argv", ["demo", "--bedrock"]), patch.dict("os.environ", {"AWS_REGION": "eu-north-1"}), \
                patch("festiops.demo.connect_bedrock", return_value=backend), redirect_stderr(output), \
                self.assertRaises(SystemExit) as caught:
            main()

        self.assertEqual(caught.exception.code, 1)
        self.assertIn("Titan Text Embeddings V2 request in eu-north-1 after SDK retries", output.getvalue())
        self.assertIn("fixture-request", output.getvalue())
        backend.embed.assert_called_once()
        backend.propose.assert_not_called()

    def test_verified_stock_increase_skips_model_and_keeps_upstream_output_version(self):
        embed = Mock()
        propose = Mock()
        engine = build_event(SemanticAllocator(embed, propose))
        engine.run()
        record_mug_stock(engine, 25)
        self.assertEqual(engine.run().revalidated, ("allocation",))
        embed.assert_not_called()
        propose.assert_not_called()
        self.assertEqual(engine.decision_history("fulfilment")[-1].version, 1)

    def test_bedrock_workflow_ranks_graph_candidates_and_repairs_selectively(self):
        def invoke_embedding(**request):
            self.assertEqual(request["modelId"], TITAN_EMBEDDINGS_V2)
            payload = json.loads(request["body"])
            self.assertTrue(payload["normalize"])
            vector = [0.0, 1.0] if "water bottle" in payload["inputText"] else [2.0, 0.0]
            return {"body": BytesIO(json.dumps({"embedding": vector}).encode())}

        def invoke_agent(prompt, *, structured_output_model):
            self.assertIs(structured_output_model, SubstitutionProposal)
            payload = json.loads(prompt)
            candidates = payload["candidates"]
            self.assertEqual([item["sku"] for item in candidates], ["notebook", "bottle"])
            self.assertGreater(candidates[0]["similarity"], candidates[1]["similarity"])
            self.assertEqual(candidates[0]["evidence"]["fact_id"], "catalog/notebook")
            self.assertEqual(payload["preferred_gift_evidence"]["version"], 2)
            return SimpleNamespace(structured_output=SubstitutionProposal(
                substitutions=[Substitute(sku="notebook", quantity=payload["shortfall"])],
            ))

        runtime = Mock()
        runtime.invoke_model.side_effect = invoke_embedding
        model = object()
        backend = BedrockBackend(model, runtime)
        factory = Mock(return_value=invoke_agent)
        engine = build_event(SemanticAllocator(backend.embed, backend.propose))
        with patch.dict("sys.modules", {"strands": SimpleNamespace(Agent=factory)}):
            engine.run()
            factory.assert_not_called()
            runtime.invoke_model.assert_not_called()
            record_mug_stock(engine, 15)
            repair = engine.run()

        self.assertCountEqual(repair.executed, ("allocation", "budget", "fulfilment"))
        self.assertEqual(repair.reused, ("venue", "schedule"))
        decision = engine.decision_history("allocation")[-1]
        self.assertEqual(decision.contract.agent_id, "bedrock_gift_allocator")
        self.assertEqual([(item["sku"], item["quantity"]) for item in decision.result],
                         [("mug", 15), ("notebook", 5)])
        versions = dict(decision.contract.fact_versions)
        self.assertIn("catalog/bottle", versions)
        self.assertNotIn("catalog/journal", versions)
        self.assertEqual(runtime.invoke_model.call_count, 3)
        self.assertEqual(factory.call_args.kwargs["tools"], [])
        self.assertIs(factory.call_args.kwargs["model"], model)

    def test_model_proposals_cannot_publish_invalid_repairs(self):
        cases = (
            ([Substitute(sku="journal", quantity=5)], "unknown or repeated"),
            ([Substitute(sku="notebook", quantity=11)], "invalid substitute quantity"),
            ([Substitute(sku="notebook", quantity=4)], "headcount or replacement budget"),
            ([Substitute(sku="bottle", quantity=5)], "headcount or replacement budget"),
        )
        for substitutions, problem in cases:
            with self.subTest(substitutions=substitutions):
                propose = Mock(return_value=SubstitutionProposal(substitutions=substitutions))
                engine = build_event(SemanticAllocator(lambda _: [1.0], propose))
                engine.run()
                record_mug_stock(engine, 15)
                engine.record_fact("budget_limit", "event", 45_300, "organiser")

                with self.assertRaisesRegex(ValueError, problem):
                    engine.run()
                self.assertEqual(len(engine.decision_history("allocation")), 1)
                self.assertEqual(len(engine.decision_history("fulfilment")), 1)
                self.assertIn("allocation", engine.stale_tasks())
