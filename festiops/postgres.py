"""PostgreSQL persistence for the existing transactional event store."""

from contextlib import contextmanager
import re
from time import time

from .store import EventStore


class PostgresConnection:
    def __init__(self, connection):
        self.connection = connection

    @staticmethod
    def statement(sql: str) -> str:
        schema = re.fullmatch(r"PRAGMA table_info\((\w+)\)", sql)
        if schema:
            return ("SELECT column_name AS name FROM information_schema.columns "
                    f"WHERE table_schema='festiops' AND table_name='{schema[1]}'")
        sql = re.sub(r"\b(start|end)\b", r'"\1"', sql)
        sql = sql.replace(" BLOB ", " BYTEA ").replace(" REAL", " DOUBLE PRECISION")
        sql = sql.replace("CURRENT_TIMESTAMP", "(CURRENT_TIMESTAMP::text)")
        for table in ("runs", "notifications", "approved_actions"):
            sql = sql.replace(f"CREATE TABLE IF NOT EXISTS {table} (",
                              f"CREATE TABLE IF NOT EXISTS {table} (rowid BIGSERIAL UNIQUE,")
        if sql.startswith("INSERT OR IGNORE"):
            sql = sql.replace("INSERT OR IGNORE", "INSERT", 1) + " ON CONFLICT DO NOTHING"
        return sql

    def execute(self, sql, params=None):
        sql = self.statement(sql)
        if params is not None:
            sql = sql.replace('%', '%%').replace('?', '%s')
        return self.connection.execute(sql, params)

    def executemany(self, sql, params):
        with self.connection.cursor() as cursor:
            cursor.executemany(self.statement(sql).replace('?', '%s'), params)


class PostgresEventStore(EventStore):
    def __init__(self, dsn: str, *, clock=time):
        from psycopg.conninfo import conninfo_to_dict
        from psycopg.rows import dict_row
        from psycopg_pool import ConnectionPool

        self._clock = clock
        settings = conninfo_to_dict(dsn)
        sslmode = settings.get("sslmode", "require") if settings.get("host") in ("localhost", "127.0.0.1") else "require"
        self._pool = ConnectionPool(dsn, min_size=1, max_size=4, open=False,
                                    kwargs={"row_factory": dict_row, "sslmode": sslmode})
        self._pool.open(wait=True)
        with self._transaction(write=True) as db:
            db.execute("CREATE SCHEMA IF NOT EXISTS festiops")
            db.execute("REVOKE ALL ON SCHEMA festiops FROM PUBLIC")
        self._initialize()

    @contextmanager
    def _transaction(self, *, write=False):
        with self._pool.connection() as connection, connection.transaction():
            if write:
                # Match SQLite's serialized writers, including job claims and booking checks.
                connection.execute("SELECT pg_advisory_xact_lock(641228731)")
            else:
                connection.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            connection.execute("SET LOCAL search_path TO festiops, pg_catalog")
            yield PostgresConnection(connection)

    def _initialize_notifications(self, db):
        # Keep notifications in the same transaction as the run transition.
        db.connection.execute("""CREATE OR REPLACE FUNCTION notify_run() RETURNS trigger
            LANGUAGE plpgsql SET search_path = festiops, pg_catalog AS $$
            BEGIN
                IF TG_OP = 'INSERT' THEN
                    INSERT INTO notifications(id,event_id,run_id,kind,message)
                    VALUES(NEW.id||':pending',NEW.event_id,NEW.id,'pending','Planning or disruption queued')
                    ON CONFLICT DO NOTHING;
                ELSE
                    IF NEW.status <> OLD.status AND NEW.status IN ('succeeded','failed','cancelled','superseded') THEN
                        INSERT INTO notifications(id,event_id,run_id,kind,message)
                        VALUES(NEW.id||':'||NEW.status,NEW.event_id,NEW.id,NEW.status,
                            CASE WHEN NEW.status='succeeded' THEN 'Plan published; approval pending'
                                 ELSE COALESCE(NEW.error,NEW.status) END) ON CONFLICT DO NOTHING;
                    END IF;
                    IF OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL THEN
                        INSERT INTO notifications(id,event_id,run_id,kind,message)
                        VALUES(NEW.id||':approved',NEW.event_id,NEW.id,'approved','Plan approved')
                        ON CONFLICT DO NOTHING;
                    END IF;
                END IF;
                RETURN NEW;
            END $$""")
        db.execute("DROP TRIGGER IF EXISTS notify_run ON runs")
        db.execute("CREATE TRIGGER notify_run AFTER INSERT OR UPDATE ON runs FOR EACH ROW EXECUTE FUNCTION notify_run()")
        for table in ("events", "runs", "updates", "bookings", "notifications", "shared_resources", "approved_actions", "guest_trials"):
            db.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
