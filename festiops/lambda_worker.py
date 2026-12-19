"""Process DynamoDB job inserts through the shared FestiOps worker."""

from functools import lru_cache
import logging
import os

from boto3 import client

from .demo import connect_bedrock
from .dynamo import DynamoEventStore, LeaseBusy
from .giftchain import SemanticAllocator
from .worker import Planner, execute_lease

logger = logging.getLogger(__name__)


def process_records(event: dict, store: DynamoEventStore, allocator: SemanticAllocator | None = None,
                    *, planner: Planner | None = None, context=None) -> dict:
    for record in event["Records"]:
        image = record.get("dynamodb", {}).get("NewImage", {})
        if record.get("eventName") != "INSERT" or image.get("kind") != {"S": "JOB"}:
            continue
        sequence = record["dynamodb"]["SequenceNumber"]
        try:
            if context is not None and context.get_remaining_time_in_millis() < 5_000:
                raise LeaseBusy("Invocation is near its time limit")
            lease = store.claim_run(image["event_id"]["S"], image["id"]["S"])
            if lease is not None and not execute_lease(store, lease, allocator, planner=planner):
                raise LeaseBusy("Run lost its lease while processing the record")
        except Exception as error:
            # The stream retries from the first failed sequence. Leave subsequent records untouched.
            logger.warning("Retrying stream record %s (%s)", sequence, type(error).__name__)
            return {"batchItemFailures": [{"itemIdentifier": sequence}]}
    return {"batchItemFailures": []}


@lru_cache(maxsize=1)
def _runtime() -> tuple[DynamoEventStore, SemanticAllocator | None, Planner | None]:
    store = DynamoEventStore(client("dynamodb"), os.environ["FESTIOPS_TABLE"])
    if not os.getenv("BEDROCK_MODEL_ID"):
        return store, None, None
    bedrock = connect_bedrock()
    return store, SemanticAllocator(bedrock.embed, bedrock.propose), bedrock.propose


def handler(event: dict, context) -> dict:
    store, allocator, planner = _runtime()
    return process_records(event, store, allocator, planner=planner, context=context)
