# FestiOps, GiftChain and SYNAPSE

Hosted authentication: enable Supabase Email and Anonymous providers, configure redirect URL and email delivery, and verify registration and sign-in on Vercel. Guest workspaces retain a one-event demo limit.

Hosted workspace integration: configure Supabase Free and Railway using [SUPABASE_DEPLOYMENT.md](SUPABASE_DEPLOYMENT.md); verify anonymous session isolation through Vercel. Local SQLite remains supported.

Deadline priorities implemented: local goal planning, existing gift price/recipient editing, master-plan scenario coverage and submission walkthrough. Deferred beyond the submission pass: arbitrary scheduling and activities, full catalog/profile creation and import, broader context contracts and memory synchronization, full local vector-only workflow recomputation, and live AWS/model integration. See [SUBMISSION.md](SUBMISSION.md).

Stretch progress: the SDK has optional Neptune and AgentCore Memory adapters, persistent local memory and a checkpoint repository. FestiOps exposes resource editing, including an owner-wide dated-event pool and individually bookable equipment units, notifications, templates and document review. A local action queue requires explicit current-revision approval and passes a stable idempotency key to an injected transport. Remaining stretch work includes live adapter verification and automatic synchronization, vendor-specific external API configuration, automated external dispatch and model-based evaluation.

FestiOps plans events and recovers from disruptions across venues, staffing, schedules and budgets. GiftChain handles recipient preferences, catalog search, gift allocation and fulfilment. Both register workflows and agents with SYNAPSE, which owns task execution, context retrieval, dependency tracking and decision history.

## Work in priority order

1. **P0 durable vertical slice — verified locally.** The CLI and FastAPI/SQLite worker share the same workflow. Integration tests cover persistent facts, idempotent input, conditional publication and worker fencing.
2. **P0 planning and verification — deterministic local layer.** Gift selection jointly considers stock, pickup and recipient compatibility. The local worker has deadlines, job cancellation and conditional checkpoint reuse. The hosted worker and live model workflow still need end-to-end verification.
3. **P0 AWS execution — worker verified offline.** DynamoDB and the stream-driven Lambda worker preserve conditional publication and update deduplication. Verify Bedrock and the hosted event mapping on an authorized account, then connect the hosted API, authentication and evidence storage.
4. **P1 product and evidence — local submission slice verified.** The `/demo` dashboard has five workspaces (Event, GiftChain, Graph, SYNAPSE, Evaluation Lab). It shows disruption recovery, recipients and pickup, the task and agent registry, batch timelines, historical facts and contracts, published plan diffs, 17 deterministic paired comparisons, 20 controlled master-plan scenarios and report export. The full live/vector benchmark, model usage measurement and deployment remain open. See [evaluation results](EVALUATION.md).

[Project status](PROJECT_STATUS.md) records verified behavior and gaps. The diagram describes the target deployment.

```mermaid
flowchart LR
    UI[React on Amplify Hosting] --> API[API Gateway HTTP API]
    Cognito --> API
    API --> Ingest[API Lambda]
    Ingest --> DB[DynamoDB events, facts, decisions and jobs]
    DB -->|Job stream| Worker[SYNAPSE worker Lambda]
    Worker --> DB
    Worker -->|Strands Agents| Bedrock[Amazon Bedrock]
    Worker --> S3[S3 evidence and run artifacts]
    Worker --> CloudWatch
    Ingest --> CloudWatch
```

## 1. Local SYNAPSE core

- Validate a bounded task DAG and route tasks by capability and registered agent priority. Start with registered Python callables and explicit task graphs.
- Keep append-only fact versions with source and timestamps. Use NetworkX for the domain entity graph and task dependencies. Compile context from required facts, bounded relationship traversal and upstream decisions.
- Record exact input versions and the graph query's fact membership in a context contract. On a fact change, mark affected decisions and downstream tasks for reevaluation. Stage replacements, check the input snapshot at commit and publish the repair atomically.
- Exercise the engine with a GiftChain stock reduction from 20 mugs to 15. Allocate five substitutes, refresh the budget and fulfilment decisions, and preserve the venue and schedule decisions.

Run the local slice with Python 3.11 or newer.

```sh
python -m pip install -e .
python -m festiops.demo
python -m unittest discover -s tests -v
```

Create one `Engine` per event plan. Register directed relationships and tasks at construction, then call `record_fact`, `run`, and `decision_history`. Agents receive an isolated snapshot of their inputs and return JSON proposals. Report new observations through `record_fact` and call `run` again to repair the plan. `stale_tasks` shows pending work while the last committed decisions remain available in history.

The local engine orders fact versions by ingestion. It records the observation time for audit and treats repeated identical values as no-ops. Graph retrieval follows allowlisted edge types and captures which facts matched, so a newly added matching fact invalidates affected work even if every previously read fact is unchanged. Each repair uses an event-wide revision check and can be retried after `SnapshotConflict`. Graph topology and workflow definitions are fixed for the lifetime of the in-memory engine. Persistent storage follows in phase 3.

## 2. Bedrock agents and GraphRAG

The GiftChain stock-shortfall workflow now uses a fresh Strands agent per proposal with a Pydantic output schema. It calls Bedrock only when stock is insufficient. Titan Text Embeddings V2 ranks the descriptions of in-stock, affordable products reachable through `CARRIES` edges against volunteer preferences. Strands receives at most eight candidates with fact IDs, versions and sources. If the leading semantic candidates cannot cover the shortfall within budget, the workflow attempts a lower-cost shortlist. [Strands Bedrock provider](https://strandsagents.com/latest/documentation/docs/user-guide/concepts/model-providers/amazon-bedrock/) · [Titan Text Embeddings](https://docs.aws.amazon.com/bedrock/latest/userguide/titan-embedding-models.html)

SYNAPSE tracks every fact that can affect retrieval, including graph-eligible products that never reach the shortlist. GiftChain verifies the proposed SKUs, stock, headcount and total replacement cost before publishing. Fulfilment and budget remain deterministic. The demo saves no inventory reservations or orders.

To run the Bedrock demo in PowerShell, configure AWS credentials and a region with access to Titan Text Embeddings V2 and a Bedrock chat model that supports tool use. Set `BEDROCK_MODEL_ID` to the model ID or inference profile available to your account.

```powershell
python -m pip install -e ".[bedrock]"
$env:AWS_REGION = "us-east-1"
$env:BEDROCK_MODEL_ID = "<your model or inference profile ID>"
python -m festiops.demo --bedrock
```

Future work includes model-generated task graphs, evidence and freshness ranking beyond the catalog, and version tracking for approved read tools. Put orders, reservations and notifications behind authorized application actions with idempotency keys.

## 3. Durable execution on AWS

- The implemented DynamoDB store scopes events and jobs, persists immutable checkpoints, and conditionally advances the published revision. The SAM template configures the stream, worker role and failed-delivery queue. Larger plans and evidence still need an S3 artifact store.
- Put FastAPI behind API Gateway and a short-lived API Lambda. Use Cognito JWTs and check event membership at the API. Return a job ID for plan and disruption requests and expose job status plus the published plan and its history. [API Gateway JWT authorizers](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-jwt-authorizer.html)
- Check live job delivery, Bedrock permissions and inference results on the intended test account. Extend CloudWatch instrumentation beyond current run and retry logging. [Lambda and DynamoDB Streams](https://docs.aws.amazon.com/lambda/latest/dg/with-ddb.html)

## 4. Product workflows and evaluation

- Extend venue, staffing and resource inputs beyond fixture inventory as real operational data becomes available. Dated local events already share fixture bookings within a workspace. Live vendor integrations and configurable resource pools remain open.
- Historical contracts use recorded fact versions. Old runs without a trace or a published snapshot show what is missing.
- Extend the Evaluation Lab with a vector-only baseline and repeated live model measurements. The local lab records paired engine execution, affected-task recall for annotated fixtures, and publication checks. Deploy the UI to Amplify Hosting and provision the backend after account setup and approval.
