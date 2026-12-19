"""Bedrock inference and embeddings for SYNAPSE agent registrations."""

import json
from functools import lru_cache
from typing import TypeVar

from pydantic import BaseModel

from .models import JsonValue

Proposal = TypeVar("Proposal", bound=BaseModel)
TITAN_EMBEDDINGS_V2 = "amazon.titan-embed-text-v2:0"


class BedrockBackend:
    def __init__(self, model, runtime, *, embedding_model_id: str = TITAN_EMBEDDINGS_V2):
        self._model = model
        self._runtime = runtime
        self._embedding_model_id = embedding_model_id
        self.embed = lru_cache(maxsize=256)(self._embed)

    @classmethod
    def connect(cls, *, model_id: str, region: str) -> "BedrockBackend":
        from boto3 import Session
        from botocore.config import Config
        from strands.models import BedrockModel

        config = Config(connect_timeout=5, read_timeout=60,
                        retries={"mode": "standard", "total_max_attempts": 3})
        session = Session(region_name=region)
        model = BedrockModel(
            model_id=model_id, boto_session=session, boto_client_config=config,
            streaming=False, max_tokens=750,
        )
        return cls(model, session.client("bedrock-runtime", config=config))

    def propose(self, system_prompt: str, payload: JsonValue, schema: type[Proposal]) -> Proposal:
        from strands import Agent

        prompt = json.dumps(payload, ensure_ascii=False, allow_nan=False)
        if len(prompt.encode("utf-8")) > 12_000:
            raise ValueError("Bedrock proposal context exceeds the byte budget")
        # A fresh agent keeps conversation history scoped to this proposal.
        agent = Agent(model=self._model, system_prompt=system_prompt, tools=[], callback_handler=None)
        result = agent(prompt, structured_output_model=schema)
        if not isinstance(result.structured_output, schema):
            raise ValueError("Strands did not return the requested structured proposal")
        return result.structured_output

    def _embed(self, text: str) -> tuple[float, ...]:
        response = self._runtime.invoke_model(
            modelId=self._embedding_model_id,
            contentType="application/json",
            accept="application/json",
            body=json.dumps({"inputText": text, "normalize": True}),
        )
        body = response["body"]
        try:
            return tuple(json.loads(body.read())["embedding"])
        finally:
            body.close()
