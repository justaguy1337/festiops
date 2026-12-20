"""Optional graph and memory providers. Published engine state remains authoritative."""

from collections.abc import Iterable
from contextlib import closing
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
from typing import Protocol
from datetime import datetime, UTC

import networkx as nx
from pydantic import TypeAdapter

from .models import EngineState, Fact, Relation, Task

FACT = TypeAdapter(Fact)
STATE = TypeAdapter(EngineState)


class GraphProvider(Protocol):
    def reachable(self, entities: Iterable[str], kinds: frozenset[str], hops: int) -> set[str]: ...


class NetworkXGraph:
    def __init__(self, relations: Iterable[Relation]):
        self.graph = nx.MultiDiGraph()
        for edge in relations:
            self.graph.add_edge(edge.source, edge.target, key=edge.kind)

    def reachable(self, entities: Iterable[str], kinds: frozenset[str], hops: int) -> set[str]:
        reached = set(entities)
        frontier = reached.copy()
        for _ in range(hops):
            frontier = {target for _, target, kind in self.graph.out_edges(frontier, keys=True)
                        if kind in kinds} - reached
            reached.update(frontier)
            if not frontier:
                break
        return reached


class NeptuneGraph:
    """Immutable, event-scoped graph projection using a caller-supplied neptunedata client."""

    def __init__(self, client, scope: str, snapshot: str, relations: Iterable[Relation]):
        self.client, self.scope, self.snapshot = client, scope, snapshot
        self.relations = tuple(relations)

    @classmethod
    def connect(cls, endpoint: str, scope: str, snapshot: str, relations: Iterable[Relation]):
        import boto3
        return cls(boto3.client("neptunedata", endpoint_url=endpoint), scope, snapshot, relations)

    def _query(self, query: str, **parameters):
        return self.client.execute_open_cypher_query(
            openCypherQuery=query, parameters=json.dumps(
                {"scope": self.scope, "snapshot": self.snapshot, **parameters})).get("results", [])

    def project(self, state: EngineState, tasks: Iterable[Task] = ()) -> None:
        for edge in self.relations:
            self._query("MERGE (a:SynapseEntity {scope:$scope,snapshot:$snapshot,id:$source}) "
                        "MERGE (b:SynapseEntity {scope:$scope,snapshot:$snapshot,id:$target}) "
                        "MERGE (a)-[:SYNAPSE_EDGE {kind:$kind}]->(b)",
                        source=edge.source, target=edge.target, kind=edge.kind)
        for history in state.facts.values():
            for fact in history:
                self._query("MERGE (f:SynapseFact {scope:$scope,snapshot:$snapshot,id:$id,version:$version}) "
                            "ON CREATE SET f.payload=$payload",
                            id=fact.id, version=fact.version, payload=FACT.dump_json(fact).decode())
        for task in tasks:
            for upstream in task.depends_on:
                self._query("MERGE (a:SynapseTask {scope:$scope,snapshot:$snapshot,id:$upstream}) "
                            "MERGE (b:SynapseTask {scope:$scope,snapshot:$snapshot,id:$task}) "
                            "MERGE (a)-[:DEPENDS_UPON]->(b)", upstream=upstream, task=task.id)

    def fact_history(self, fact_id: str) -> tuple[Fact, ...]:
        rows = self._query("MATCH (f:SynapseFact {scope:$scope,snapshot:$snapshot,id:$id}) "
                           "RETURN f.payload AS payload ORDER BY f.version", id=fact_id)
        return tuple(FACT.validate_json(row["payload"]) for row in rows)

    def downstream(self, task_id: str) -> tuple[str, ...]:
        rows = self._query("MATCH (a:SynapseTask {scope:$scope,snapshot:$snapshot,id:$id})"
                           "-[:DEPENDS_UPON]->(b:SynapseTask {scope:$scope,snapshot:$snapshot}) "
                           "RETURN b.id AS id ORDER BY b.id", id=task_id)
        return tuple(row["id"] for row in rows)

    def reachable(self, entities: Iterable[str], kinds: frozenset[str], hops: int) -> set[str]:
        rows = self._query("MATCH (a:SynapseEntity {scope:$scope,snapshot:$snapshot})"
                           "-[r:SYNAPSE_EDGE]->(b:SynapseEntity {scope:$scope,snapshot:$snapshot}) "
                           "RETURN a.id AS source,b.id AS target,r.kind AS kind")
        local = NetworkXGraph(self.relations)
        remote = NetworkXGraph(Relation(row["source"], row["kind"], row["target"]) for row in rows)
        # Reject incomplete or unexpected projections; contracts may only include trusted topology.
        expected = local.reachable(entities := tuple(entities), kinds, hops)
        if remote.reachable(entities, kinds, hops) != expected:
            raise ValueError("Graph projection does not match the authoritative snapshot")
        return expected


class MemoryProvider(Protocol):
    def remember(self, scope: str, fact: Fact) -> None: ...
    def observations(self, scope: str) -> tuple[Fact, ...]: ...


class SQLiteMemory:
    def __init__(self, path: Path):
        self.path = path
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS observations (scope TEXT, id TEXT, version INTEGER,"
                       "payload BLOB, PRIMARY KEY(scope,id,version))")

    def remember(self, scope: str, fact: Fact) -> None:
        payload = FACT.dump_json(fact)
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("INSERT OR IGNORE INTO observations VALUES (?,?,?,?)", (scope, fact.id, fact.version, payload))
            existing = db.execute("SELECT payload FROM observations WHERE scope=? AND id=? AND version=?",
                                  (scope, fact.id, fact.version)).fetchone()[0]
            if existing != payload:
                raise ValueError("Conflicting immutable observation")

    def observations(self, scope: str) -> tuple[Fact, ...]:
        with closing(sqlite3.connect(self.path)) as db:
            return tuple(FACT.validate_json(row[0]) for row in db.execute(
                "SELECT payload FROM observations WHERE scope=? ORDER BY id,version", (scope,)))


class AgentCoreMemory:
    """Raw versioned observations, with extraction disabled to retain exact provenance."""

    def __init__(self, client, memory_id: str):
        self.client, self.memory_id = client, memory_id

    @classmethod
    def connect(cls, memory_id: str):
        import boto3
        return cls(boto3.client("bedrock-agentcore"), memory_id)

    def remember(self, scope: str, fact: Fact) -> None:
        scope = sha256(scope.encode()).hexdigest()
        payload = FACT.dump_json(fact).decode()
        self.client.create_event(memoryId=self.memory_id, actorId=scope, sessionId="observations",
                                 eventTimestamp=datetime.now(UTC), extractionMode="SKIP",
                                 clientToken=sha256((scope + payload).encode()).hexdigest(),
                                 payload=[{"conversational": {"role": "OTHER", "content": {"text": payload}}}])

    def observations(self, scope: str) -> tuple[Fact, ...]:
        scope = sha256(scope.encode()).hexdigest()
        options = dict(memoryId=self.memory_id, actorId=scope, sessionId="observations", includePayloads=True)
        facts = []
        while True:
            result = self.client.list_events(**options)
            for event in result["events"]:
                if event["actorId"] == scope and event["sessionId"] == "observations":
                    facts.extend(FACT.validate_json(item["conversational"]["content"]["text"])
                                 for item in event["payload"])
            if not result.get("nextToken"):
                break
            options["nextToken"] = result["nextToken"]
        return tuple(facts)


def current_observations(provider: MemoryProvider, scope: str, state: EngineState) -> tuple[Fact, ...]:
    """Admit only observations identical to the current authoritative fact."""
    return tuple(sorted({fact.id: fact for fact in provider.observations(scope)
                         if state.facts.get(fact.id) and state.facts[fact.id][-1] == fact}.values(),
                        key=lambda fact: fact.id))
