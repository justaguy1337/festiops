# FestiOps — judge walkthrough and submission

FestiOps helps campus event organisers recover from late disruptions. GiftChain solves gift allocation and fulfilment; SYNAPSE tracks facts, versions and dependencies and selectively repairs an affected plan.

## Demo

From a clean checkout, install Python 3.11+ and Node 22.12+ dependencies:

```powershell
python -m pip install -e ".[test]"
cd frontend
npm ci
cd ..
python -m festiops.local
```

Open [the dashboard](http://localhost:5173/demo). Create a 120-attendee event with 20 volunteers and budget ₹50,000. Publish the plan, then report mug stock 15 in GiftChain. Observe 15 mugs and five notebooks, ₹45,250 total and selective execution in SYNAPSE. Open Graph and the historical contracts to inspect the changed fact version. Run Evaluation Lab and download its report. Ctrl+C stops the local services.

## Architecture

```mermaid
flowchart LR
    UI[React dashboard] --> API[FastAPI]
    API --> DB[(SQLite: facts, runs, bookings)]
    DB --> Worker[Deterministic worker]
    Worker --> Engine[SYNAPSE: DAG and context contracts]
    Engine --> Gift[GiftChain: constrained assignment]
    Engine --> Plan[Venue, schedule and budget]
    Gift --> Verify[Validated decisions]
    Plan --> Verify
    Verify -->|Lease/revision conditional publication| DB
```

The hosted design uses Amazon Bedrock and Strands, DynamoDB Streams and Lambda, with API Gateway, Cognito and Amplify planned. The DynamoDB worker and optional Neptune/AgentCore adapters exist and were exercised offline. Live model inference and the hosted deployment remain unverified.

## Measured results

- Mug stock loss and venue cancellation execute 3 of 5 tasks (40% fewer).
- Vendor and projector disruptions execute 2 of 5 tasks (60% fewer).
- Volunteer cancellation executes 4 of 5 tasks (20% fewer).
- 17 paired local scenarios agree; eight additional safety checks cover timeouts, invalid proposals, missing facts, conflicting/duplicate updates, stale publication, and untrusted text. The report maps these results to all 20 scenarios requested in the master plan.

Task counts measure actual deterministic execution. They do not establish live token savings or cloud latency. The local vector comparison uses term counts; full model-based benchmarks remain pending.

## Suggested three-minute recording

| Time | Show |
|---|---|
| 0:00–0:20 | Landing page, organiser disruption problem and selective recovery. |
| 0:20–0:45 | Create the event, publish initial plan; show 20 mugs and ₹45,000. |
| 0:45–1:10 | Graph, context contracts and current revision. |
| 1:10–1:40 | Reduce stock to 15; publish 15 mugs plus five notebooks and ₹45,250. |
| 1:40–2:00 | SYNAPSE trace and history; show venue/schedule reused and failure protection. |
| 2:00–2:25 | Evaluation Lab: 17 paired comparisons and 20/20 controlled coverage; export report. |
| 2:25–2:45 | Architecture and independent SDK; disclose deterministic local provider and offline AWS tests. |
| 2:45–3:00 | Explain the benefit: keep valid work, repair affected decisions, preserve trustworthy publication. |

For an optional second demo, cancel the auditorium, select Community hall, then cancel the hall and show the refusal with the previous plan preserved.

## Submission and limitations

Include the repository source, package manifests, tests, infrastructure template, SDK, saved evaluation report and this walkthrough. Exclude local databases, credentials, caches, generated graphs, node_modules and build outputs. The live hosted app, live inference, richer arbitrary scheduling and model-based comparative metrics remain future work. Local planning recognises supported event goals and optional guest briefs; confirmed event fields remain authoritative.
