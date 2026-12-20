# Project status

Hosted accounts: visible email/password registration and sign-in, explicit browser-cached guest demo, and a transactional one-event guest limit are implemented. Live email verification requires Supabase provider/SMTP configuration.

Hosted workspace support: Supabase anonymous identity verification, browser session persistence, and PostgreSQL storage now share the existing transactional worker and ownership checks. PostgreSQL publication and owner isolation passed locally; live Supabase and Railway verification require project configuration. See [SUPABASE_DEPLOYMENT.md](SUPABASE_DEPLOYMENT.md).

## Deadline submission pass

Added deterministic natural-language workflow selection, versioned recipient preference and gift price edits, and 20-scenario master-plan coverage through 17 paired comparisons and eight additional controlled safety checks. The judge walkthrough is in [SUBMISSION.md](SUBMISSION.md). The broader natural-language parser, arbitrary activity scheduling, configurable new gift catalog items and comprehensive model evaluation remain deferred.

Verification: 59 Python tests passed, 53 Chrome tests passed, the frontend production build and deterministic demo/evaluation/scale commands passed. All 20 controlled master-plan scenarios passed and all 17 paired comparisons agreed. Eight of eight concurrent plans and repairs published successfully. The 16 temporary browser-test ports were checked after shutdown; no listeners remained.

## Stretch implementation

Implemented a graph-provider seam, optional Neptune snapshot projection and AgentCore observation adapter, SQLite memory filtering by authoritative fact versions, standalone SDK packaging and conditional checkpoint persistence. Local dashboards now support template presets, venue/vendor/equipment edits with optional owner-wide propagation to dated events, individually bookable equipment units, persistent job notifications, and explicit document observation acceptance with digest and page provenance. The evaluation adds scoped memory/document checks and a term-vector retrieval comparison. An approval-bound action queue offers simulated delivery and a transport interface with stable idempotency keys. External adapters have not been invoked. Vendor-specific API configuration, automatic cloud synchronization and full model benchmarks remain pending.

Venue reservations now participate in the same dated-event booking transaction, using the fixture's 90-minute window. Existing dated publications with recorded logistics bookings have their venue reservations migrated. New notifications begin at migration; historical run records remain accessible through SYNAPSE.

Local verification: 56 Python tests passed (including offline AWS tests), deterministic demo and evaluation passed, frontend build passed, all 52 Chrome tests passed in the full regression run. A separate concurrent measurement published eight initial plans and eight repairs. The independently built SDK wheel was installed into a separate virtual environment and ran the shipment example successfully.

Updated December 20, 2026. [Master plan](FESTIOPS_MASTER_PLAN.md) defines the target and [roadmap](ROADMAP.md) orders the remaining work.

## Baseline audit

| Feature | Audit status | Evidence and remaining gap |
|---|---|---|
| Temporal facts and provenance | Partially implemented | `synapse/engine.py` retains immutable in-memory versions with source and two timestamps. Durable storage, update IDs and expected-version checks are absent at baseline. |
| Graphs, routing and DAG validation | Partially implemented | NetworkX domain traversal and DAG planning validation; priority-based capability dispatch. Tests reject invalid DAGs and catch graph collection changes. Planner input is a fixed template. Dynamic plan proposals and API graph views are missing. |
| Scheduler and context contracts | Partially implemented | Bounded task count, deterministic sequential execution, isolated inputs, fact/decision versions and collection membership. Parallelism, execution bounds, traces and durable run contracts remain. |
| Conditional publication | Verified complete in memory | `test_concurrent_fact_change_discards_the_staged_run` and `test_failed_repair_keeps_published_decisions_and_can_be_retried` verify atomic revision checks and rollback. Cross-process publication remains. |
| Primary stock disruption | Verified complete in the CLI | `python -m festiops.demo` allocates 15 mugs and five notebooks after the update, totals INR 45,250 and reuses venue and schedule. Aggregate allocation has no recipient-level assignments, exclusions or deadlines. |
| Verification and selective recovery | Partially implemented | Stock, headcount and budget checks plus dependency-driven reruns are verified. Valid-but-affected decisions are not yet checked for reuse. Full event feasibility and approval remain. |
| Bedrock, Strands and catalog GraphRAG | Partially implemented | `synapse/bedrock.py` and `festiops/giftchain.py` integrate typed proposals and graph-filtered ranking. The offline suite exercises synthetic responses and invalid proposals. Account-specific live inference is blocked by missing AWS credentials and model configuration. |
| Persistent state, jobs, API and approval | Missing | The baseline has no backend persistence or HTTP entry point. |
| UI, AWS infrastructure, metrics and benchmarks | Missing | No frontend, cloud resources, reproducible infrastructure or measured evaluation at baseline. Paid provisioning requires approval. |

Baseline commands from `D:\github\festivia` were `python -m unittest discover -s tests -v` (7 passed) and `python -m festiops.demo` (passed). Python 3.11.9, Node 24.19.0 and npm 11.17.0 are available. FastAPI and its test dependencies are installed locally. The enclosing Git repository is `D:\github`, on unborn `master`. The project files and master plan are untracked. No Git state or master-plan content was changed.

## Durable local milestone

Verified complete for the synthetic stock-update workflow. `festiops/store.py` persists fact and decision versions, atomically accepts updates and enqueues jobs, and fences publication by project revision, active run, lease token and expiry. `festiops/api.py` and `festiops/worker.py` share SQLite. `tests/test_durable_workflow.py` covers reopening the API and store, successful publication, duplicate updates, expected versions, stale approval, lease reclamation, stale workers and failed-run retry. The suite passed 10 tests. The local API runs as one organiser on loopback. Cognito and hosted ownership enforcement remain missing. Approvals record intent against the current revision and have no external side effects.

## Orchestration and verification milestone

- **Verified locally:** harmless stock changes refresh the allocation contract while keeping its decision version. Budget and fulfilment remain reusable. Bounded parallel batches block dependent work until the upstream batch completes.
- **Verified with a mock planner:** a natural-language goal can select an optional guest brief and order tasks through registered templates. Missing required tasks are rejected without publication. The accepted graph is restored by subsequent workers. Live planning through Bedrock remains unverified.
- **Verified locally:** deterministic recipient matching checks exclusions, per-recipient price limits, coverage, duplicate IDs and pickup readiness. Venue selection checks capacity and availability. The stock-shortfall fixture preserves the first 15 mug assignments. Aggregate candidate selection and recipient matching are separate; a feasible alternative mix can require a new proposal.
- **Verified locally:** 17 Python tests passed. The seven [deterministic evaluation cases](EVALUATION.md) agreed with full recomputation, including four infeasible plans. The stock-shortfall fixture executed 3 of 5 tasks.

## Operator dashboard milestone

Verified locally. The React dashboard creates events, shows published decisions and recipient assignments, submits stock changes, and exposes interactive task and catalog graphs, contract inspection, run trace and local approval. `npm run build` passed TypeScript and Vite. `npm run test:e2e` passed the complete stock recovery in Chrome using the real local API and worker. The browser test uses temporary ports and a separate database.

## Local run history and plan comparison

The dashboard lists an event’s runs newest first, shows the current published revision and defaults to comparing the latest two successful runs. Comparisons show before-and-after decision outputs and the newer run’s execution trace. SQLite writes each successful output snapshot in the lease-fenced publication transaction. Failed and superseded jobs have no published snapshot, and failed repairs preserve the last published revision.

Existing SQLite files migrate on open. Older rows can retain their status, trace and failure reason, but lack a run-level trigger, source and an exact output snapshot. The dashboard flags missing snapshots instead of using current outputs to fill them in.

Local verification passed all 29 Python tests, including five offline Moto tests, the TypeScript/Vite build and all four Chrome Playwright demos. Chrome verified the stock repair’s 20 mugs before and 15 mugs plus five notebooks after, the ₹45,000 to ₹45,250 budget change and reuse of venue and schedule. It also verified the failed venue repair’s explanation and the continued availability of published revision 2.

## Local Evaluation Lab

The dashboard runs the same 12 deterministic scenarios as `python -m festiops.evaluate`. Both strategies receive identical updated facts. The Lab reports whether the plans agree, how many tasks each strategy executed, which tasks were preserved or revalidated, and why infeasible plans were rejected. It measures individual engine runs in memory and leaves event and run history in SQLite untouched. All 12 scenarios agreed. Stock and venue repairs executed 3 of 5 tasks, volunteer cancellation executed 4 of 5, and caterer and projector repairs executed 2 of 5. See [evaluation results](EVALUATION.md).

The 29-test Python suite, frontend build and all five Chrome tests passed. The new Chrome case verifies task counts, allocation revalidation, venue and equipment rejection reasons, and that running the Lab leaves saved events unchanged.

## Local roadmap implementation

- **GiftChain** now chooses a stock-feasible gift mix alongside recipient compatibility and pickup readiness. For a selected mix, fulfilment keeps compatible prior assignments subject to recipient preferences. Budget checks use the full event cost. Incompatible repairs leave the last publication intact.
- **Planning edits and shared bookings** are available through the dashboard. Edits version event inputs and schedule slots. Dated events in the same workspace share fixture resources. Lease-fenced publication checks overlaps and replaces the event's bookings and plan in one transaction. Undated workspaces retain the isolated demo behavior.
- **SYNAPSE execution controls** cover local task acceptance deadlines, pending or running job cancellation, capability routing allowlists and completed-batch checkpoints. A retry accepts a stored checkpoint only for the same input snapshot and matching task contracts. Traces show completed, revalidated, reused and resumed tasks, along with dispatch and timeout information where available. Local Python calls are cooperative and may finish computation after cancellation.
- **Historical evidence and evaluation** expose a run's recorded decision contract and fact values by version. The Lab compares 14 fixtures, runs two additional SQLite publication checks, and exports JSON with task counts, outcomes, and timing scope. All 14 paired outcomes agreed and both publication checks passed.

Verified with 35 Python tests, the deterministic demo, the evaluation CLI, the frontend build, and eight Chrome tests. The stock demo still publishes 15 mugs and five notebooks for ₹45,250 and reuses venue and schedule.

## Dashboard rebuild milestone

Verified locally. `/demo` is rebuilt in Tailwind on the landing page's design system ([DESIGN.md](DESIGN.md)) and lives in `frontend/src/dashboard/`. It has five workspaces: **Event**, **GiftChain**, **Graph**, **SYNAPSE** and **Evaluation Lab**. The URL keeps the event and workspace (`/demo?event=<id>#<workspace>`), so reloads, including during a running job, return to the same view. An empty database offers event creation, a lost API connection shows an error and recovers, and an error boundary keeps the shell usable if one workspace fails. [README](README.md) has the workspace tour.

Until this rebuild, `/demo` showed the older violet dashboard. When the landing page was added, `/demo` was deliberately wired to the unchanged `Dashboard.tsx` and its `styles.css`; it was not caching or a routing bug. Those files are now deleted.

The backend additions are read-only and live in `festiops/`: `GET /registry` (from `registry()` in `festiops/registry.py` and the shared `event_agents()` in `festiops/demo.py`), `batches` in `/events/{id}/graph` (from `task_batches()`), `recipients` and `pickup` in `/events/{id}/gifts`, and the run trigger `Stock update · <fact_id>` for stock updates. `synapse/` is unchanged. Model usage reads `Not measured: local deterministic provider`.

Verified on December 20, 2026: `python -m unittest discover -s tests -v` ran 37 tests: 36 passed and 1 was skipped (the offline AWS module without `.[aws-test]`). `python -m festiops.evaluate` completed. `npm run build` passed. `npm run test:e2e` passed 46 Chrome tests across the recovery, dashboard-shell, graph, synapse, lab and mobile specs. `tests/test_landing_report.py` now also checks the rerun table in [ARCHITECTURE.md](ARCHITECTURE.md) against the evaluation.

Event management, verified on December 20, 2026: events can be renamed (`PATCH /events/{id}`, name only, no rerun), have their volunteer count or date changed (`POST /events/{id}/detail-edits`, a versioned edit that reruns the dependent tasks and releases the old date's bookings) and be deleted (`DELETE /events/{id}`, refused while a job is pending or running). `tests/test_event_management.py` covers these. The run: 44 Python tests (43 passed, 1 skipped), `npm run build`, and 51 Chrome tests including `manage.spec.ts`. The DynamoDB prototype store is unchanged: it only supports stock updates.

Known limits of this milestone:

- No production hosting rewrite for `/demo` has been applied. [AWS deployment](AWS_DEPLOYMENT.md) documents the step.
- Model tokens, cost and latency are not measured locally.
- The vector-only baseline has not been run.
- The project has no Git history yet.
- At 390px wide, the vendors table scrolls horizontally inside its own wrapper.

## Remaining gaps and blockers

- **Live Bedrock check from the user's workstation:** AWS sign-in succeeded, and Stockholm listed Nova Lite and Titan Text Embeddings V2 as `ACTIVE`. The first Titan embedding call returned `ThrottlingException` after SDK retries, so the live repair stopped before invoking Nova Lite. The applied Titan quota for this account remains to be checked.

- **AWS worker verified offline:** DynamoDB checkpoint and job transactions, the Lambda stream handler and SAM configuration are implemented. All 22 Python tests passed, including five AWS integration tests using boto3, Moto and the production handler. The SAM template passed `cfn-lint`, and the packaged handler imported successfully. The hosted stack remains undeployed. Live verification needs the named AWS profile, Region and authorized model ID described in [AWS setup](AWS_DEPLOYMENT.md). Hosted API routing, Cognito ownership checks and S3 artifacts remain open.
- **Venue cancellation verified locally:** a 120-attendee event moves to the 130-seat Community hall, reruns venue, schedule and budget, and keeps allocation and fulfilment. Cancelling the hall explains why the 90-seat Seminar room is insufficient and preserves the last published revision. The demo uses fixture venue data.
- **Volunteer cancellation:** the local roster and gift count are updated atomically. Duty rankings retain volunteers who are still available. Schedule, allocation, budget and fulfilment rerun, with the venue decision preserved. The fixture treats the support roster and attendee count separately.
- **Operating scope:** the shared booking pool and available activities are fixture-backed. External reservations, live vendors, and configurable resource pools remain open.
- **Live evaluation:** a vector-only baseline, model token and cost measurements, and repeated live model runs remain open.
