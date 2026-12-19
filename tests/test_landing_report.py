import json
import unittest
from pathlib import Path

from festiops.evaluate import evaluate

ROOT = Path(__file__).resolve().parents[1]
REPORT = ROOT / "frontend" / "src" / "landing" / "evaluation.json"
ARCHITECTURE = ROOT / "ARCHITECTURE.md"
# Same names as TITLES in frontend/src/landing/Circuit.tsx.
TITLES = {"venue": "Venue", "schedule": "Schedule", "allocation": "Gift allocation", "fulfilment": "Fulfilment", "budget": "Budget"}


def without_timings(value):
    if isinstance(value, dict):
        return {key: without_timings(item) for key, item in value.items() if key != "elapsed_ms"}
    if isinstance(value, list):
        return [without_timings(item) for item in value]
    return value


class LandingReportTests(unittest.TestCase):
    def test_landing_page_report_matches_current_evaluation(self):
        # The landing page shows this saved report; regenerate it with python -m festiops.evaluate when this fails.
        saved = json.loads(REPORT.read_text(encoding="utf-8"))
        current = json.loads(json.dumps(evaluate()))  # tuples become lists, as in the saved file
        self.assertEqual(without_timings(saved), without_timings(current))

    def test_architecture_table_matches_evaluation(self):
        lines = ARCHITECTURE.read_text(encoding="utf-8").splitlines()
        start = lines.index("## What reruns after each disruption")
        rows = {}
        for line in lines[start + 1:]:
            if line.startswith("#"):
                break
            if line.startswith("|") and not line.startswith("|---"):
                cells = [cell.strip() for cell in line.strip("|").split("|")]
                rows[cells[0]] = cells
        labels = lambda cell: set() if cell == "None" else {label.strip() for label in cell.split(",")}
        published = [result for result in evaluate()["results"] if result["selective"]["published"]]
        self.assertTrue(published)
        for result in published:
            with self.subTest(result["title"]):
                self.assertIn(result["title"], rows)
                _, reruns, reused = rows[result["title"]]
                self.assertEqual(labels(reruns), {TITLES[task] for task in result["selective"]["executed_tasks"]})
                self.assertEqual(labels(reused), {TITLES[task] for task in result["selective"]["preserved_tasks"]})


if __name__ == "__main__":
    unittest.main()
