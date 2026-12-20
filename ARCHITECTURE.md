# Architecture

## Optional SDK providers

Engine topology lookup uses a GraphProvider, defaulting to NetworkX. Neptune supports an explicitly requested snapshot projection; remote topology must agree with the declared graph before it can influence context. SQLiteMemory and AgentCoreMemory are scoped observation stores; current_observations checks against versioned authoritative facts. WorkflowRepository supports independent, revision-checked SQLite checkpoint publication. FestiOps remains responsible for its transactional event, booking, run and approval state.

```mermaid
flowchart LR
    Client[React operator dashboard] --> API[FastAPI]
    API --> DB[(SQLite)]
    DB --> Worker[Leased worker]
    Worker --> Engine[SYNAPSE]
    Engine --> Agents[FestiOps and GiftChain]
    Agents -. optional .-> Bedrock[Strands and Amazon Bedrock]
    Worker -->|Conditional publication| DB
```

SYNAPSE can run in memory or export a typed checkpoint. It owns the task DAG, graph-traversal context, versioned facts and decisions, and staged execution. Independent stages can run in bounded parallel batches. The optional planner selects registered templates, and the engine validates dependency references and cycles. Every selected workflow retains venue, scheduling, allocation, budget and fulfilment checks.

SQLite owns event revisions and authoritative publication. The update transaction stores the new fact history, bumps the event revision, queues a job and records its deduplication ID. The worker claims one run, computes against a detached checkpoint, and publishes only while its lease token, lease expiry, source revision and active run still match. Readers can see the last published output while it is stale. Approval checks the same event revision and records local intent.

An event-details edit (volunteer count or date) follows the same update path. A date change also clears the event's vendor bookings in that transaction, so the rerun schedule claims slots on the new date. Renaming touches only the name and queues nothing. Deleting removes the event's updates, bookings, runs and row in one transaction and is refused while a job is pending or running, so no worker can publish into a deleted event.

A revalidation can update a task's context contract without changing the decision output version. Downstream tasks consume output versions, so they are reused when their other inputs still match. GiftChain uses this path for stock-only changes that leave prior quantities feasible.

GiftChain ranks catalog candidates within eligible graph relationships, validates quantity and budget constraints, then matches recipients to available quantities with a deterministic min-cost flow. The current solver checks feasibility for the proposed aggregate quantities and preserves stable assignment order when preferences are tied. Regional and cloud services in the [roadmap](ROADMAP.md) describe the intended deployment.

The AWS worker path uses separate DynamoDB items for event metadata, immutable checkpoints, job records and update receipts. A transaction moves the event pointer and queues each accepted change; the Streams handler claims only the addressed job and invokes the same engine runner as SQLite. Publication atomically fences the worker's lease and event revision. The SAM template defines this worker path and its discarded-record destination. [AWS setup and verification](AWS_DEPLOYMENT.md)

## User journey

1. The landing page at `/` explains the recovery idea with recorded fixture results from `frontend/src/landing/evaluation.json`. It makes no API calls.
2. The dashboard at `/demo` lists events from SQLite. With no events it offers event creation. **New event** creates one, and **Run initial plan** queues the first job. The worker publishes the first revision.
3. The organiser reports a disruption: a venue or volunteer cancellation, an unavailable supplier, a schedule or planning-input edit in **Event**, or a stock update in **GiftChain**. The API stores the new fact version and queues a repair in one transaction.
4. **SYNAPSE** shows the job while it runs. When it settles, the latest run shows which tasks executed, were revalidated or were reused. The organiser can approve the revision, or retry a failed or cancelled run. Approval records intent only; nothing is bought or sent.
5. **Graph** shows the task dependencies, catalog relationships and agents, with the tasks a change affects highlighted. **Evaluation Lab** reruns the deterministic scenarios in memory and compares selective recovery with full recomputation.

The URL keeps the selected event and workspace (`/demo?event=<id>#synapse`), so a reload or a shared link returns to the same view.

## How the parts interact

```mermaid
sequenceDiagram
    participant B as Browser (/demo)
    participant A as FastAPI
    participant D as SQLite
    participant W as Worker
    participant S as SYNAPSE engine
    participant G as GiftChain agents
    B->>A: POST disruption or update
    A->>D: Store fact version, bump revision, queue job (one transaction)
    A-->>B: 202 with job ID
    W->>D: Claim job with a lease
    W->>S: Build engine from the event checkpoint
    S->>S: Mark affected tasks from context contracts
    S->>G: Run affected tasks in dependency batches
    G-->>S: Proposals (validated before use)
    S-->>W: Staged decisions and trace
    W->>D: Publish if lease, revision and active run still match
    B->>A: Poll GET /runs/{id}, /events/{id}/plan, /gifts, /graph
    A->>D: Read published plan and run history
    A-->>B: JSON
```

Locally, every agent is a deterministic Python function and no model is called. The worker uses Bedrock only when started with `--bedrock`, and the dashboard reports model usage as `Not measured: local deterministic provider`. `GET /registry` describes the local deterministic agents and the default task set from `event_agents()` and `build_event()` in `festiops/demo.py`. It does not reflect a worker started with `--bedrock`, and the dashboard's agent views show that default task set, not the workflow of a goal-planned event. `GET /events/{id}/graph` adds `batches`, the topological generations that can run together.

## What reruns after each disruption

Rows come from the selective strategy in `python -m festiops.evaluate` (saved in `frontend/src/landing/evaluation.json`). `tests/test_landing_report.py` checks that this table matches the evaluation.

| Disruption | Reruns | Reused |
|---|---|---|
| Mug stock drops from 20 to 15 | Gift allocation, Fulfilment, Budget | Venue, Schedule |
| Venue cancellation | Venue, Schedule, Budget | Gift allocation, Fulfilment |
| Volunteer cancellation | Gift allocation, Schedule, Fulfilment, Budget | Venue |
| Caterer unavailable | Schedule, Budget | Venue, Gift allocation, Fulfilment |
| Check-in projector unavailable | Schedule, Budget | Venue, Gift allocation, Fulfilment |
| Recipient needs a substitute | Gift allocation, Schedule, Fulfilment, Budget | Venue |
| Mug stock increases to 25 | None | Venue, Gift allocation, Schedule, Fulfilment, Budget |
| Unrelated evidence | None | Venue, Gift allocation, Schedule, Fulfilment, Budget |
| Gift price increases | Gift allocation, Fulfilment, Budget | Venue, Schedule |
| New suitable venue | Venue, Schedule, Budget | Gift allocation, Fulfilment |
| Stock loss then venue cancellation | Venue, Schedule, Budget | Gift allocation, Fulfilment |

A task reruns when a fact or upstream decision in its context contract changed. Otherwise its published decision is reused. When stock rises to 25, the allocation is revalidated against the new stock without a new decision version, so nothing downstream reruns. Six further scenarios have no feasible plan: no compatible gift, insufficient inventory, no venue that fits, overlapping equipment, an impossible budget and a missed pickup deadline. Each is rejected with a reason, and the last published plan stays in place. Full recomputation reaches the same outcome in all 17 paired scenarios.
