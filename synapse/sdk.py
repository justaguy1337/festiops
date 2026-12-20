"""Small domain-independent persistence helpers for the SYNAPSE public API."""

from contextlib import closing
from collections.abc import Callable
from dataclasses import replace
from copy import deepcopy
from pathlib import Path
import sqlite3

from .engine import Engine, SnapshotConflict
from .providers import STATE, MemoryProvider
from .models import Agent, Context, JsonValue


def verified_agent(agent: Agent, verify: Callable[[Context, JsonValue], None]) -> Agent:
    """Wrap a proposal with a deterministic verifier that raises on invalid output."""
    def propose(context: Context) -> JsonValue:
        result = agent.propose(deepcopy(context))
        verify(deepcopy(context), deepcopy(result))
        return result
    return replace(agent, propose=propose, preserve=None)


def archive_observations(provider: MemoryProvider, scope: str, engine: Engine) -> None:
    """Explicitly project a committed checkpoint's exact fact versions into memory."""
    for history in engine.checkpoint().facts.values():
        for fact in history:
            provider.remember(scope, fact)


class WorkflowRepository:
    """Store engine snapshots using conditional SQLite revision checks."""

    def __init__(self, path: Path):
        self.path = path
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS workflows (scope TEXT PRIMARY KEY,revision INTEGER,state BLOB)")

    def load(self, scope: str):
        with closing(sqlite3.connect(self.path)) as db:
            row = db.execute("SELECT state FROM workflows WHERE scope=?", (scope,)).fetchone()
            return None if row is None else STATE.validate_json(row[0])

    def publish(self, scope: str, engine: Engine, expected_revision: int | None) -> None:
        snapshot = engine.checkpoint()
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT revision FROM workflows WHERE scope=?", (scope,)).fetchone()
            if (row[0] if row else None) != expected_revision:
                raise SnapshotConflict("Workflow revision changed")
            if expected_revision is not None and snapshot.revision <= expected_revision:
                raise SnapshotConflict("New workflow revision must advance")
            db.execute("INSERT INTO workflows VALUES(?,?,?) ON CONFLICT(scope) DO UPDATE SET "
                       "revision=excluded.revision,state=excluded.state",
                       (scope, snapshot.revision, STATE.dump_json(snapshot)))
