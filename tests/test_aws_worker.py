from importlib.util import find_spec
import os
import unittest
from unittest.mock import patch

if find_spec("moto") is None:
    raise unittest.SkipTest("Install .[aws-test] for offline AWS tests")

import boto3
from moto import mock_aws

from festiops.demo import build_event
from festiops.dynamo import DynamoEventStore
from festiops.lambda_worker import _runtime, handler, process_records
from festiops.store import LEASE_ATTEMPTS, Conflict, NotFound


class AWSWorkerTests(unittest.TestCase):
    def setUp(self):
        mock = mock_aws()
        mock.start()
        self.addCleanup(mock.stop)
        self.client = boto3.client("dynamodb", region_name="us-east-1")
        self.streams = boto3.client("dynamodbstreams", region_name="us-east-1")
        table = self.client.create_table(
            TableName="festiops-test", BillingMode="PAY_PER_REQUEST",
            AttributeDefinitions=[{"AttributeName": key, "AttributeType": "S"} for key in ("PK", "SK")],
            KeySchema=[{"AttributeName": "PK", "KeyType": "HASH"}, {"AttributeName": "SK", "KeyType": "RANGE"}],
            StreamSpecification={"StreamEnabled": True, "StreamViewType": "NEW_IMAGE"},
        )
        self.arn = table["TableDescription"]["LatestStreamArn"]
        self.now = 10
        self.store = DynamoEventStore(self.client, "festiops-test", clock=lambda: self.now)
        self.event = self.store.create_event("owner", "Christmas celebration", 120, 20, 50_000)
        _runtime.cache_clear()
        self.addCleanup(_runtime.cache_clear)

    def stream_event(self):
        shards = self.streams.describe_stream(StreamArn=self.arn)["StreamDescription"]["Shards"]
        records = []
        for shard in shards:
            iterator = self.streams.get_shard_iterator(
                StreamArn=self.arn, ShardId=shard["ShardId"], ShardIteratorType="TRIM_HORIZON",
            )["ShardIterator"]
            records.extend(self.streams.get_records(ShardIterator=iterator)["Records"])
        return {"Records": records}

    def update(self, **overrides):
        fields = {"update_id": "vendor-2", "fact_id": "catalog/mug", "expected_version": 1,
                  "new_value": 15, "source": "supplier confirmation"}
        return self.store.update_stock("owner", self.event, **(fields | overrides))

    def test_lambda_processes_stream_inserts_and_repeated_stock_delivery(self):
        initial = self.store.start_plan("owner", self.event)
        self.assertEqual(self.store.start_plan("owner", self.event), initial)
        with patch.dict(os.environ, {"FESTIOPS_TABLE": "festiops-test", "AWS_DEFAULT_REGION": "us-east-1",
                                     "BEDROCK_MODEL_ID": ""}):
            self.assertEqual(handler(self.stream_event(), None), {"batchItemFailures": []})
            repair = self.update()
            self.assertEqual(repair, self.update())
            with self.assertRaises(Conflict):
                self.update(new_value=14)
            with self.assertRaises(Conflict):
                self.update(update_id="late")
            with self.assertRaises(NotFound):
                self.store.event_engine("another-owner", self.event)
            records = self.stream_event()
            self.assertEqual(handler(records, None), {"batchItemFailures": []})
            self.assertEqual(handler(records, None), {"batchItemFailures": []})

        event, engine = self.store.event_engine("owner", self.event)
        updates = [r for r in self.stream_event()["Records"] if r["eventName"] == "INSERT"
                   and r["dynamodb"]["NewImage"].get("kind") == {"S": "JOB"}]
        self.assertEqual(len(updates), 2)
        self.assertEqual(event["revision"], event["published_revision"])
        self.assertEqual(engine.decision_history("budget")[-1].result["total_inr"], 45_250)
        self.assertEqual([fact.version for fact in engine.fact_history("catalog/mug")], [1, 2])
        job = self.store.run("owner", self.event, repair)
        self.assertEqual(job["attempts"], 1)
        self.assertCountEqual(job["trace"]["executed"], ["allocation", "budget", "fulfilment"])
        self.assertEqual(job["trace"]["reused"], ["venue", "schedule"])

    def test_concurrent_update_does_not_leave_a_job_or_update_for_the_losing_write(self):
        transact = self.client.transact_write_items
        race = True

        def interleave(**kwargs):
            nonlocal race
            if race:
                race = False
                self.update(update_id="winning-update", new_value=16)
            return transact(**kwargs)

        with patch.object(self.client, "transact_write_items", side_effect=interleave):
            with self.assertRaises(Conflict):
                self.update()

        items = self.client.query(
            TableName="festiops-test", KeyConditionExpression="PK = :event",
            ExpressionAttributeValues={":event": {"S": f"EVENT#{self.event}"}},
        )["Items"]
        self.assertEqual(sum(item["kind"]["S"] == "JOB" for item in items), 1)
        self.assertEqual(sum(item["kind"]["S"] == "UPDATE" for item in items), 1)
        self.assertEqual(sum(item["kind"]["S"] == "CHECKPOINT" for item in items), 2)
        _, engine = self.store.event_engine("owner", self.event)
        self.assertEqual(engine.fact_history("catalog/mug")[-1].value["in_stock"], 16)

    def test_stream_retries_active_lease_and_older_worker_cannot_replace_its_successor(self):
        first = self.store.start_plan("owner", self.event)
        original = self.store.claim_run(self.event, first, lease_seconds=5)
        other = self.store.create_event("owner", "Second event", 120, 20, 50_000)
        second = self.store.start_plan("owner", other)
        events = self.stream_event()
        sequence = next(record["dynamodb"]["SequenceNumber"] for record in events["Records"]
                        if record["dynamodb"].get("NewImage", {}).get("id") == {"S": first})
        self.assertEqual(process_records(events, self.store), {"batchItemFailures": [{"itemIdentifier": sequence}]})
        self.assertEqual(self.store.run("owner", other, second)["status"], "pending")

        self.now = 15
        successor = self.store.claim_run(self.event, first, lease_seconds=5)
        engine = build_event(state=original.state)
        run = engine.run()
        self.assertFalse(self.store.complete(original, engine, run))
        repair = self.update()
        self.assertFalse(self.store.complete(successor, engine, run))
        self.assertFalse(self.store.fail(successor, "stale worker error"))
        self.assertEqual(self.store.run("owner", self.event, first)["status"], "superseded")
        self.assertEqual(process_records(self.stream_event(), self.store), {"batchItemFailures": []})
        self.assertEqual(self.store.run("owner", self.event, repair)["status"], "succeeded")

    def test_expired_attempts_are_bounded_and_failed_run_can_be_requeued(self):
        run_id = self.store.start_plan("owner", self.event)
        for _ in range(LEASE_ATTEMPTS):
            self.assertIsNotNone(self.store.claim_run(self.event, run_id, lease_seconds=1))
            self.now += 1
        self.assertEqual(process_records(self.stream_event(), self.store), {"batchItemFailures": []})
        failed = self.store.run("owner", self.event, run_id)
        self.assertEqual(failed["status"], "failed")
        self.assertEqual(failed["attempts"], LEASE_ATTEMPTS)
        retry = self.store.retry("owner", self.event, run_id)
        self.assertEqual(process_records(self.stream_event(), self.store), {"batchItemFailures": []})
        self.assertEqual(self.store.run("owner", self.event, retry)["status"], "succeeded")

    def test_failed_publication_leaves_an_intact_checkpoint(self):
        initial = self.store.start_plan("owner", self.event)
        self.assertEqual(process_records(self.stream_event(), self.store), {"batchItemFailures": []})
        self.assertEqual(self.store.run("owner", self.event, initial)["status"], "succeeded")
        repair = self.update()
        with patch("festiops.dynamo._MAX_PAYLOAD", 1):
            self.assertEqual(process_records(self.stream_event(), self.store), {"batchItemFailures": []})
        self.assertEqual(self.store.run("owner", self.event, repair)["status"], "failed")
        event, engine = self.store.event_engine("owner", self.event)
        self.assertEqual(event["published_revision"], 1)
        self.assertEqual(event["revision"], 2)
        self.assertEqual(engine.decision_history("budget")[-1].result["total_inr"], 45_000)
