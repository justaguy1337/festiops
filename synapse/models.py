from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Callable

from pydantic import JsonValue as JsonValue

Versions = tuple[tuple[str, int], ...]


@dataclass(frozen=True)
class Fact:
    id: str
    entity: str
    value: JsonValue
    source: str
    version: int
    observed_at: datetime
    recorded_at: datetime


@dataclass(frozen=True)
class Relation:
    source: str
    kind: str
    target: str


@dataclass(frozen=True)
class Task:
    id: str
    capability: str
    depends_on: tuple[str, ...] = ()
    required_facts: tuple[str, ...] = ()
    entities: tuple[str, ...] = ()
    relation_kinds: frozenset[str] = frozenset()
    hops: int = 0
    allowed_agents: frozenset[str] | None = None


@dataclass(frozen=True)
class ContextContract:
    task_id: str
    agent_id: str
    fact_versions: Versions
    decision_versions: Versions
    related_fact_ids: tuple[str, ...]
    schema_version: int = 1


@dataclass(frozen=True)
class Decision:
    task_id: str
    version: int
    result: JsonValue
    contract: ContextContract
    committed_at: datetime | None = None
    contract_revision: int = 1


@dataclass(frozen=True)
class Context:
    contract: ContextContract
    facts: dict[str, Fact]
    decisions: dict[str, Decision]
    previous: Decision | None = None


@dataclass(frozen=True)
class Agent:
    id: str
    capabilities: frozenset[str]
    propose: Callable[[Context], JsonValue]
    priority: int = 0
    preserve: Callable[[Context, dict[str, Fact], JsonValue], bool] | None = None


@dataclass(frozen=True)
class Run:
    executed: tuple[str, ...]
    reused: tuple[str, ...]
    revalidated: tuple[str, ...] = ()
    resumed: tuple[str, ...] = ()


@dataclass(frozen=True)
class EngineState:
    revision: int
    facts: dict[str, tuple[Fact, ...]]
    decisions: dict[str, tuple[Decision, ...]]
    workflow: dict[str, tuple[str, ...]] | None = None


@dataclass(frozen=True)
class Plan:
    stale: tuple[str, ...]
    decisions: dict[str, Decision]
