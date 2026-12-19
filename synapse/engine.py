from __future__ import annotations

import json
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor, TimeoutError as WaitTimeout
from copy import deepcopy
from dataclasses import replace
from datetime import UTC, datetime
from threading import Lock
from time import monotonic

import networkx as nx

from .models import (
    Agent, Context, ContextContract, Decision, EngineState, Fact, JsonValue, Plan, Relation, Run, Task,
)


class SnapshotConflict(RuntimeError):
    """The input snapshot changed while this run was preparing decisions."""


class ExecutionStopped(RuntimeError):
    """The run was cancelled or its worker lost its lease."""


class TaskDeadlineExceeded(RuntimeError):
    """A staged task exceeded the configured acceptance deadline."""

    def __init__(self, task_id: str):
        super().__init__(f"Task {task_id} exceeded its execution deadline")
        self.task_id = task_id


class Engine:
    """Execute and repair one plan against an in-memory event graph."""

    def __init__(
        self,
        tasks: Iterable[Task],
        agents: Iterable[Agent],
        relations: Iterable[Relation] = (),
        *,
        task_limit: int = 64,
        state: EngineState | None = None,
        max_workers: int = 1,
    ) -> None:
        tasks = tuple(tasks)
        if not 1 <= len(tasks) <= task_limit:
            raise ValueError(f"Expected between 1 and {task_limit} tasks")
        if not 1 <= max_workers <= task_limit:
            raise ValueError(f"Expected between 1 and {task_limit} workers")
        self._max_workers = max_workers
        self._tasks = {task.id: task for task in tasks}
        if len(self._tasks) != len(tasks) or "" in self._tasks:
            raise ValueError("Task IDs must be nonempty and unique")

        agents = sorted(agents, key=lambda agent: (-agent.priority, agent.id))
        if len({agent.id for agent in agents}) != len(agents) or any(
            not agent.id for agent in agents
        ):
            raise ValueError("Agent IDs must be nonempty and unique")
        self._routes: dict[str, Agent] = {}
        dependencies = nx.DiGraph()
        dependencies.add_nodes_from(self._tasks)
        for task in tasks:
            agent = next((candidate for candidate in agents if task.capability in candidate.capabilities
                          and (task.allowed_agents is None or candidate.id in task.allowed_agents)), None)
            if agent is None:
                raise ValueError(f"No agent for capability {task.capability!r}")
            self._routes[task.id] = agent
            if unknown := set(task.depends_on) - self._tasks.keys():
                raise ValueError(f"Unknown dependencies for {task.id!r}: {sorted(unknown)}")
            if task.hops < 0:
                raise ValueError(f"Negative graph traversal depth for {task.id!r}")
            dependencies.add_edges_from((upstream, task.id) for upstream in task.depends_on)
        if not nx.is_directed_acyclic_graph(dependencies):
            raise ValueError("Task dependencies contain a cycle")
        self._batches = tuple(tuple(batch) for batch in nx.topological_generations(dependencies))
        self._order = tuple(task_id for batch in self._batches for task_id in batch)

        self._relations = tuple(relations)
        graph = nx.MultiDiGraph()
        for relation in self._relations:
            graph.add_edge(relation.source, relation.target, key=relation.kind)
        self._context_entities: dict[str, set[str]] = {}
        for task in tasks:
            reached = set(task.entities)
            frontier = reached.copy()
            for _ in range(task.hops):
                frontier = {
                    target
                    for _, target, kind in graph.out_edges(frontier, keys=True)
                    if kind in task.relation_kinds
                } - reached
                if not frontier:
                    break
                reached.update(frontier)
            self._context_entities[task.id] = reached

        state = deepcopy(state) if state is not None else EngineState(0, {}, {})
        self._facts = {key: list(history) for key, history in state.facts.items()}
        self._decisions = {key: list(history) for key, history in state.decisions.items()}
        self._revision = state.revision
        self._workflow = state.workflow
        self._lock = Lock()

    def checkpoint(self) -> EngineState:
        """Return a detached snapshot of all recorded versions."""
        with self._lock:
            return deepcopy(EngineState(
                self._revision,
                {key: tuple(history) for key, history in self._facts.items()},
                {key: tuple(history) for key, history in self._decisions.items()},
                self._workflow,
            ))

    def plan(self) -> Plan:
        _, facts, decisions = self._snapshot()
        stale = self._stale(facts, decisions, self._related_facts(facts))
        return Plan(stale, deepcopy(decisions))

    def graph(self) -> dict[str, tuple]:
        """Return topology and recorded supports for the current decisions."""
        _, _, decisions = self._snapshot()
        return {
            "relations": self._relations,
            "tasks": tuple(self._tasks[key] for key in self._order),
            "contracts": tuple(item.contract for item in decisions.values()),
        }

    def record_fact(
        self,
        fact_id: str,
        entity: str,
        value: JsonValue,
        source: str,
        *,
        observed_at: datetime | None = None,
    ) -> Fact:
        if not all((fact_id, entity, source)):
            raise ValueError("Fact ID, entity and source are required")
        if observed_at is not None and observed_at.utcoffset() is None:
            raise ValueError("observed_at must include a timezone")
        encoded = json.dumps(value, allow_nan=False, sort_keys=True)
        with self._lock:
            versions = self._facts.setdefault(fact_id, [])
            if versions:
                current = versions[-1]
                if entity != current.entity:
                    raise ValueError(f"Fact {fact_id!r} already belongs to {current.entity!r}")
                if encoded == json.dumps(current.value, sort_keys=True):
                    return deepcopy(current)

            now = datetime.now(UTC)
            fact = Fact(
                fact_id, entity, json.loads(encoded), source, len(versions) + 1,
                observed_at if observed_at is not None else now, now,
            )
            versions.append(fact)
            self._revision += 1
            return deepcopy(fact)

    def fact_history(self, fact_id: str) -> tuple[Fact, ...]:
        with self._lock:
            return deepcopy(tuple(self._facts.get(fact_id, ())))

    def decision_history(self, task_id: str) -> tuple[Decision, ...]:
        with self._lock:
            return deepcopy(tuple(self._decisions.get(task_id, ())))

    def stale_tasks(self) -> tuple[str, ...]:
        """List tasks with missing or outdated decisions in execution order."""
        return self.plan().stale

    def run(
        self, *, task_timeout: float | None = None, can_continue: Callable[[], bool] | None = None,
        resume: dict[str, Decision] | None = None,
        save: Callable[[dict[str, Decision]], None] | None = None,
        on_dispatch: Callable[[tuple[str, ...]], None] | None = None,
    ) -> Run:
        if task_timeout is not None and task_timeout <= 0:
            raise ValueError("Task timeout must be positive")
        state = self.checkpoint()
        facts = {key: history[-1] for key, history in state.facts.items()}
        decisions = {key: history[-1] for key, history in state.decisions.items()}
        related = self._related_facts(facts)
        staged: dict[str, Decision] = {}
        executed: list[str] = []
        revalidated: list[str] = []
        resumed: list[str] = []
        resume = resume or {}

        def check_running() -> None:
            if can_continue is not None and not can_continue():
                raise ExecutionStopped("Run interrupted by cancellation or lease loss")

        timed = task_timeout is not None or can_continue is not None
        executor = ThreadPoolExecutor(max_workers=self._max_workers) if timed or self._max_workers > 1 else None
        try:
            for batch in self._batches:
                for offset in range(0, len(batch), self._max_workers):
                    check_running()
                    keys = batch[offset:offset + self._max_workers]
                    inputs = decisions.copy()
                    def run_task(key: str) -> tuple[Decision | None, bool, float]:
                        decision, restored = self._decide(key, facts, inputs, related[key], state.facts, resume.get(key))
                        return decision, restored, monotonic()

                    if on_dispatch is not None:
                        on_dispatch(keys)
                    deadline = monotonic() + task_timeout if task_timeout is not None else None
                    futures = [executor.submit(run_task, key) for key in keys] if executor else []
                    for index, key in enumerate(keys):
                        if executor is None:
                            decision, restored, _ = run_task(key)
                        else:
                            future = futures[index]
                            while True:
                                check_running()
                                remaining = deadline - monotonic() if deadline is not None else None
                                if remaining is not None and remaining <= 0 and not future.done():
                                    raise TaskDeadlineExceeded(key)
                                try:
                                    decision, restored, finished_at = future.result(
                                        timeout=min(0.05, max(0, remaining)) if remaining is not None else 0.05)
                                    break
                                except WaitTimeout:
                                    if future.done():
                                        # Distinguish a provider's TimeoutError from polling the future.
                                        decision, restored, finished_at = future.result()
                                        break
                            if deadline is not None and finished_at > deadline:
                                raise TaskDeadlineExceeded(key)
                        if decision is None:
                            continue
                        previous = decisions.get(key)
                        if restored:
                            resumed.append(key)
                        if previous is not None and decision.version == previous.version:
                            revalidated.append(key)
                        elif not restored:
                            executed.append(key)
                        staged[key] = decisions[key] = decision
                    if save is not None and staged:
                        save(staged.copy())
            check_running()
        finally:
            if executor is not None:
                executor.shutdown(wait=not timed, cancel_futures=True)

        with self._lock:
            if self._revision != state.revision:
                raise SnapshotConflict("Plan state changed during execution. Retry the run.")
            if staged:
                committed_at = datetime.now(UTC)
                for key, decision in staged.items():
                    self._decisions.setdefault(key, []).append(
                        replace(decision, committed_at=committed_at)
                    )
                self._revision += 1

        computed = set(executed).union(resumed)
        return Run(tuple(executed), tuple(key for key in self._order if key not in computed),
                   tuple(revalidated), tuple(resumed))

    def _decide(
        self, task_id: str, facts: dict[str, Fact], decisions: dict[str, Decision],
        related: tuple[str, ...], histories: dict[str, tuple[Fact, ...]], cached: Decision | None,
    ) -> tuple[Decision | None, bool]:
        task = self._tasks[task_id]
        agent = self._routes[task_id]
        fact_ids = set(task.required_facts).union(related)
        if missing := fact_ids - facts.keys():
            raise ValueError(f"Missing facts for task {task_id!r}: {sorted(missing)}")
        inputs = {fact_id: facts[fact_id] for fact_id in sorted(fact_ids)}
        upstream = {key: decisions[key] for key in sorted(task.depends_on)}
        contract = ContextContract(
            task_id=task_id,
            agent_id=agent.id,
            fact_versions=tuple((key, fact.version) for key, fact in inputs.items()),
            decision_versions=tuple((key, item.version) for key, item in upstream.items()),
            related_fact_ids=related,
        )
        current = decisions.get(task_id)
        if current is not None and current.contract == contract:
            return None, False
        if (cached is not None and cached.task_id == task_id and cached.contract == contract
                and cached.contract_revision == (current.contract_revision + 1 if current else 1)
                and (cached.version == (current.version + 1 if current else 1)
                     or current is not None and cached.version == current.version and cached.result == current.result)):
            return cached, True
        if (current is not None and agent.preserve is not None
                and current.contract.agent_id == agent.id
                and current.contract.decision_versions == contract.decision_versions):
            old_facts = {key: histories[key][version - 1] for key, version in current.contract.fact_versions}
            context = Context(contract, deepcopy(inputs), deepcopy(upstream))
            if agent.preserve(context, deepcopy(old_facts), deepcopy(current.result)):
                return replace(current, contract=contract, contract_revision=current.contract_revision + 1), False

        proposal = agent.propose(Context(contract, deepcopy(inputs), deepcopy(upstream), deepcopy(current)))
        result = json.loads(json.dumps(proposal, allow_nan=False))
        version = current.version + 1 if current is not None else 1
        contract_revision = current.contract_revision + 1 if current is not None else 1
        return Decision(task_id, version, result, contract, contract_revision=contract_revision), False

    def _snapshot(self) -> tuple[int, dict[str, Fact], dict[str, Decision]]:
        with self._lock:
            facts = {key: history[-1] for key, history in self._facts.items()}
            decisions = {key: history[-1] for key, history in self._decisions.items()}
            return self._revision, facts, decisions

    def _related_facts(self, facts: dict[str, Fact]) -> dict[str, tuple[str, ...]]:
        by_entity: dict[str, list[str]] = {}
        for key, fact in facts.items():
            by_entity.setdefault(fact.entity, []).append(key)
        return {
            key: tuple(sorted(fact_id for entity in entities for fact_id in by_entity.get(entity, ())))
            for key, entities in self._context_entities.items()
        }

    def _stale(
        self,
        facts: dict[str, Fact],
        decisions: dict[str, Decision],
        related: dict[str, tuple[str, ...]],
    ) -> tuple[str, ...]:
        stale: dict[str, None] = {}
        for key in self._order:
            if key not in decisions:
                stale[key] = None
                continue
            contract = decisions[key].contract
            task = self._tasks[key]
            if (
                contract.related_fact_ids != related[key]
                or {fact for fact, _ in contract.fact_versions} != set(task.required_facts).union(related[key])
                or {dep for dep, _ in contract.decision_versions} != set(task.depends_on)
                or any(fact not in facts or facts[fact].version != version for fact, version in contract.fact_versions)
                or any(dep in stale or decisions[dep].version != version
                       for dep, version in contract.decision_versions)
            ):
                stale[key] = None
        return tuple(stale)
