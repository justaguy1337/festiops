"""Reproducible local concurrent worker measurement using an isolated SQLite database."""

from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

from .store import EventStore
from .worker import work_once


def measure(events: int = 8, workers: int = 4) -> dict:
    with TemporaryDirectory() as directory:
        path = Path(directory) / "scale.sqlite3"
        coordinator = EventStore(path)
        owner = "local-test"
        ids = [coordinator.create_event(owner, f"Measurement {index}", 120, 20, 50_000)["id"]
               for index in range(events)]

        def drain(jobs):
            start = perf_counter()
            with ThreadPoolExecutor(max_workers=workers) as pool:
                list(pool.map(lambda _: work_once(EventStore(path)), jobs))
            elapsed = (perf_counter() - start) * 1000
            outcomes = [coordinator.run(owner, job) for job in jobs]
            return {"elapsed_ms": round(elapsed, 3), "succeeded": sum(row["status"] == "succeeded" for row in outcomes),
                    "executed_tasks": sum(len(row["trace"]["executed"]) for row in outcomes if row["trace"])}

        initial = drain([coordinator.start_plan(owner, event)["job_id"] for event in ids])
        recovery = drain([coordinator.update_stock(owner, event, update_id="shortfall", fact_id="catalog/mug",
                                                   expected_version=1, new_value=15, source="measurement")["job_id"]
                          for event in ids])
        return {"provider": "local deterministic", "events": events, "worker_threads": workers,
                "timing_scope": "worker claim, execution and SQLite publication; fixture setup and enqueue excluded",
                "initial": initial, "recovery": recovery}


if __name__ == "__main__":
    report = measure()
    print(json.dumps(report, indent=2))
    if any(report[key]["succeeded"] != report["events"] for key in ("initial", "recovery")):
        raise SystemExit(1)
