# Testing

Stretch coverage is in `tests/test_stretch.py` and `frontend/e2e/stretch.spec.ts`. It covers scoped memory and stale observation filtering, mocked cloud clients, standalone checkpoint persistence, resource edits, local notifications and document preview/acceptance. The SDK wheel can be installed separately and imported from a virtual environment. The cloud provider tests do not contact AWS.

Use Python 3.11 or newer.

```powershell
python -m pip install -e ".[test]"
python -m unittest discover -s tests -v
python -m festiops.demo
python -m festiops.evaluate
```

The deterministic suite covers the original stock loss, graph membership, DAG validation, model response validation, harmless-change reuse, independent task batches, recipient constraints, pickup deadlines, venue capacity, SQLite persistence, idempotency, stale approvals, lease fencing and retry. API tests reopen the database between steps. Mocked Bedrock tests exercise request/response behavior with synthetic data and no AWS calls.

From `frontend/`, run `npm ci`, `npm run build`, and `npm run test:e2e`. The browser suite launches Vite and the local API on temporary ports with a fresh database, and runs the deterministic worker. The specs in `frontend/e2e/` are:

- `recovery.spec.ts`: the disruption demos, compatible gift selection, dated resource conflicts, slot edits, historical evidence, job cancellation and retry, the Evaluation Lab download, the approval line, controls that disable while a request is in flight, at most one orange element lit on Event and Graph during a repair, and the landing page at `/` (the three disruption demos, a refused follow-up, section links, the FAQ and the links to and from `/demo`).
- `dashboard-shell.spec.ts`: event and workspace in the URL, unknown links, reload during a running job, an empty database, connection loss and recovery, the error boundary and an empty allocation diff.
- `graph.spec.ts`: search with no match, the keyboard node list, the Agents view, affected-task marking and the relation filter.
- `synapse.spec.ts`: the jobs list and its cancel control, the batch timeline, context packages, the agent registry, model usage, run comparison and the 390px width.
- `lab.spec.ts`: the Evaluation Lab chart, scenario table, publication checks, failure alert and JSON download.
- `manage.spec.ts`: rename, event details (roster size and date) through a selective rerun, delete with typed-name confirmation, and delete refused while a job runs.
- `mobile.spec.ts`: stock recovery at 390px with no sideways page scroll.

The landing page reads `frontend/src/landing/evaluation.json`. `tests/test_landing_report.py` fails when that file no longer matches the evaluation; regenerate it with `python -m festiops.evaluate` (UTF-8 output). The same file's `test_architecture_table_matches_evaluation` checks that the `What reruns after each disruption` table in [ARCHITECTURE.md](ARCHITECTURE.md) lists the same rerun and reused tasks as each published scenario. It expects Chrome by default. Set `FESTIOPS_TEST_BROWSER=msedge` to use Edge.

For a true Bedrock integration check, install the `bedrock` extra, configure an authorized AWS profile and model, then run `python -m festiops.demo --bedrock`. See [AWS deployment](AWS_DEPLOYMENT.md) for the remaining account checks. Treat the deterministic suite as local correctness evidence only.

Install `.[test,aws-test]` to include the five offline DynamoDB and Lambda tests in unittest discovery. The tests use Moto to exercise the boto3 transactions and feed DynamoDB stream records into the handler. Run `cfn-lint infrastructure/template.yaml` separately to validate the SAM template.
