# FestiOps + GiftChain + SYNAPSE
## Master implementation blueprint and continuation instructions

**Competition:** WeMakeDevs AWS Winter Hacks 2026 (December 17–20, 2026)  
**Project:** FestiOps, featuring GiftChain, powered by SYNAPSE  
**Tagline:** SYNAPSE — Intelligence that adapts when reality changes.  
**Status:** Existing project; implementation is already partially complete. The actual completed features must be determined from the repository, not assumed from this document.

> This is the complete target architecture and implementation brief carried forward from our planning conversation. It is not a report of completed work. The current repository is the source of truth for implementation status. Read this entire document before editing, then reconcile it against the existing code and tests.

## 1. Role and objective

Act as a senior AI systems architect, AWS cloud architect, full-stack software engineer, agentic AI researcher, and technical product designer.

Build an advanced, end-to-end project for WeMakeDevs AWS Winter Hacks. The goal is to demonstrate originality, practical impact, technical competence, reliability and engineering depth, with a strong portfolio project for potential Amazon fast-track interview consideration. An interview is not guaranteed by a hackathon submission or prize.

The project consists of three interconnected components:

1. **FestiOps:** autonomous festive event planning and disruption recovery.
2. **GiftChain:** intelligent gift recommendation, allocation, inventory, budget management and fulfilment integrated with FestiOps.
3. **SYNAPSE:** reusable, domain-independent multi-agent orchestration, context engineering, temporal knowledge graphs, memory management and adaptive execution.

The central engineering contribution is the integration of dependency-aware orchestration, graph-based context compilation, version-controlled context contracts, dynamic capability routing, selective replanning and experimentally measurable execution efficiency. This is not just a chatbot, CRUD dashboard, static graph visualisation or an LLM API wrapper.

SYNAPSE should be reusable in other domains by registering application-specific tools, agents, schemas and constraints. Do not put FestiOps-specific business logic inside the generic orchestration engine.

## 2. Resume an existing repository — mandatory first step

Some features have already been implemented. Do **not** initialise a replacement project, reset Git, discard user changes, overwrite working code, or treat every checklist item as unfinished.

Before writing code:

1. Read the entire master plan, existing README, AGENTS.md (including nested instructions applicable to each directory), project notes, dependency manifests, configuration, and existing source.
2. Inspect the directory tree, Git status, current branch, recent commits, working-tree changes and existing build/test scripts. Do not expose secrets or inspect unrelated private files.
3. Determine Python/Node versions, package manager, existing framework choices, lockfiles, AWS configuration availability and local service requirements. Check credentials by presence/identity only; never print access keys or tokens.
4. Run safe baseline checks/tests and, when practical, start the application to verify existing workflows. Record exact commands and baseline failures.
5. Produce a feature-by-feature audit: VERIFIED COMPLETE / PARTIALLY IMPLEMENTED / MISSING / BLOCKED / NOT APPLICABLE. For complete features cite source paths and tests or observed behaviour. A TODO or mock UI does not establish completion.
6. Compare actual implementation to this target plan. Preserve working equivalents even if their names, paths, frameworks or implementation details differ from the proposed structure.
7. Reuse and extend suitable modules; only refactor when there is a concrete gap, bug or maintainability reason. Avoid unnecessary dependency upgrades, duplicate modules and sweeping rewrites.
8. Select the highest-impact missing piece along the primary vertical slice. Give a concise assessment and actionable roadmap, then implement incrementally rather than stopping at a plan.
9. Keep uncommitted user changes intact. Do not revert or force-push. Do not deploy paid resources or perform irreversible external actions without appropriate approval.
10. Reconcile and update persistent project documents. Do not overwrite existing documents blindly.

Maintain these docs (adapt to existing names for equivalents):

- AGENTS.md — persistent repository conventions, constraints, architecture boundaries and links to this plan. If one already exists, merge rather than replace.
- IMPLEMENTATION_PLAN.md — actionable remaining milestones, dependency ordering and acceptance conditions.
- ARCHITECTURE.md — actual design, diagrams and integration contracts; distinguish current from proposed.
- PROJECT_STATUS.md — actual progress, feature audit, verified tests, known bugs, current task, blockers, deployment status and next steps.
- TESTING.md — commands, prerequisites and coverage.
- AWS_DEPLOYMENT.md — reproducible deployment and cleanup instructions, IAM/security notes and cost considerations.
- DECISIONS.md — decisions, rationale, alternatives, limitations and future improvements.
- EVALUATION.md — experimental design, baselines, measured results and limitations.

On every milestone update PROJECT_STATUS.md with evidence and next steps. Never mark an item complete solely because code exists. If AWS access is unavailable, build the labelled local/mock path and document exactly what remains unverified. Do not claim a mock is a live integration.

## 3. Product vision and problem statement

Festive events involve interconnected decisions about venues, budgets, vendors, volunteers, guests, equipment, food, performances, gift allocation, inventory, delivery deadlines and event schedules. A late change can invalidate multiple previously valid decisions.

Examples: venue unavailable, food vendor cancels, gift inventory decreases, volunteer drops out, price increases, delivery deadline changes, or a better venue becomes available.

Traditional planning tools require manual dependency discovery and recovery. Many multi-agent workflows rerun everything or pass unnecessary conversational context to each agent. SYNAPSE explicitly models what an agent read, what its decision depends on, whether context is current and which portions of a plan can be safely preserved.

The system must answer:

- What changed?
- Which decisions could be affected and which are genuinely invalid?
- Which capabilities and agents are required for recovery?
- Which outputs remain valid?
- Which facts and constraints should be provided as context?
- Is the context still current at publication?
- Is the revised plan feasible?
- How much computation and context overhead was avoided, including verification and memory costs?

Prioritise correctness and consistency before efficiency. If safe selective recovery cannot be established, fall back to a broader check/replan or report infeasibility.

This aligns with the winter/festive theme through a concrete user: a campus event organiser recovering from disruptions. The user has personal experience organising college club events. Keep the demo focused on a real workflow rather than generic infrastructure alone.

## 4. Product layers and full functionality

### 4.1 FestiOps — main application

- Create and configure festive events.
- Natural-language planning and structured goal decomposition.
- Venue/vendor coordination, capacity and availability.
- Budget allocation, remaining budget, cost changes.
- Volunteer scheduling and responsibility allocation.
- Equipment/resources, food/refreshments, performances, schedules.
- Integrated GiftChain workspace.
- Event disruption ingestion, affected decision review, adaptive recovery proposals.
- Historical plans, before/after comparisons, execution and validity status.
- Stakeholder-specific communication drafts.
- Human approval before external commitments, purchases or sending messages.

### 4.2 GiftChain — integrated gifting and fulfilment

- Recipient profiles, preferences, interests, categories, exclusions and restrictions.
- Product catalog, prices, confirmed inventory and delivery/pickup deadlines.
- Candidate gift recommendation and preference scoring.
- Constrained, optimised gifts/recipient assignment.
- Shared and recipient-level budget support; integration into total event budget.
- Avoid duplicate allocation, overbooking and stock oversubscription.
- Order proposals, substitution, fulfilment and distribution plan.
- Inventory changes, unavailable products and order deadline disruptions.
- Selective recovery while preserving valid assignments.

GiftChain must demonstrate a complete allocation and recovery workflow, not merely recommend gifts. Synthetic catalog and vendor data are acceptable for the prototype if clearly labelled.

### 4.3 SYNAPSE — generic engine

Register domain agents, tools, schemas, constraints, graph relationships, task templates and verification rules with the engine. Implement the following generic modules:

- Adaptive planner.
- Capability registry.
- Context compiler / hybrid retrieval.
- Domain, agent and dependency graphs.
- Temporal and episodic memory manager.
- Dependency invalidation and selective recovery.
- Context contracts and commit validation.
- Deterministic execution scheduler.
- Verification engine.
- Evaluation and execution observability.

## 5. Target architecture

```mermaid
flowchart TD
    U[Organiser / volunteers] --> UI[React + TypeScript: FestiOps / GiftChain]
    UI --> AUTH[Amazon Cognito]
    UI --> HOST[AWS Amplify Hosting]
    UI --> G[API Gateway HTTP API]
    G --> API[FastAPI Lambda API]
    API --> DB[(DynamoDB authoritative state and jobs)]
    DB --> STR[DynamoDB Streams: job INSERT trigger]
    STR --> W[Lambda SYNAPSE worker]
    subgraph ENGINE[SYNAPSE generic runtime]
      W --> P[Planner and capability registry]
      P --> S[Bounded DAG scheduler]
      S --> C[Context compiler]
      C --> KG[Temporal domain graph and decision dependencies]
      S --> A[Strands agent pool and deterministic tools]
      A --> V[Verification and versioned commit]
      KG --> V
    end
    A --> B[Amazon Bedrock inference and embeddings]
    W <--> DB
    W <--> S3[(S3 evidence, snapshots and artifacts)]
    V --> DB
    W --> CW[CloudWatch logs and metrics]
    API --> CW
    UI -. poll status and fetch graph .-> G
```

Separate API and worker functions. API accepts a validated update/plan request, writes durable state and a job, returns HTTP 202 with a run/job ID. Worker performs asynchronous bounded execution. UI polls job/run and plan status; WebSocket or SSE may be an optional enhancement if already working.

Local development should use a provider/repository abstraction (existing suitable local implementation, SQLite or in-memory for tests) and a deterministic mock model clearly labelled as mock. The actual Bedrock path must also be implemented and verified when access permits.

If the existing app uses an equivalent working architecture, preserve it and document the differences. Keep individual Lambda runs within supported runtime limits; use a durable workflow service or container backend for genuinely longer workflows if necessary. Never replace already working deployment infrastructure solely for architectural purity.

## 6. Technology stack and AWS services

| Layer | Preferred technology / use |
|---|---|
| Frontend | React, TypeScript, Vite (or existing framework), Tailwind, accessible components, Lucide icons |
| Graph UI | React Flow or Cytoscape.js |
| Charts | Recharts or existing equivalent |
| API | Python, FastAPI, Pydantic, appropriate Lambda adapter |
| Agent SDK | AWS Strands Agents; structured outputs and controlled tool calls |
| Inference | Amazon Bedrock; configurable supported model IDs, lower-cost extraction/routing and stronger complex reasoning if needed |
| Embeddings | Bedrock Titan Text Embeddings V2 or other supported model; NumPy cosine similarity for small catalog |
| Graph | NetworkX initially; reconstruct from persistent authoritative records and snapshots |
| Optimisation | OR-Tools if practical, or correct deterministic solver for MVP constraints |
| Persistence | DynamoDB for authoritative facts/versions/jobs/decisions and concurrency; S3 for documents/snapshots/artifacts |
| Hosting | Amplify Hosting for React frontend |
| Authentication | Cognito + API Gateway authorisation and application ownership checks |
| Execution | API Gateway, Lambda API, Lambda worker, DynamoDB Streams |
| Monitoring | CloudWatch structured logs and metrics |
| Infrastructure | AWS SAM or suitable existing IaC |
| Testing | Pytest, FastAPI test client, deterministic mock provider, frontend component/E2E testing, Ruff, TypeScript checking |

Essential for proposed architecture: Bedrock, Strands, Lambda, API Gateway, DynamoDB, DynamoDB Streams, S3, Amplify, CloudWatch. Cognito recommended for authenticated deployment. Optional: Neptune/Neptune Analytics for large graph backend; AgentCore Memory for conversational memory; EventBridge for scheduled integrations; SQS for larger task queues; Step Functions or ECS/Fargate for durable/long-running workflows; SNS or SES for approved notifications. Do not add services just to increase service count.

Verify current official AWS and SDK documentation for account-specific model access, regional availability, API signatures, pricing, service limits and deployment requirements. Do not assume any credits or resources are free. Use least-privilege execution roles, environment configuration, and cost controls. If the user has not authorised provisioning paid resources, explain cost and request approval as appropriate. Avoid App Runner as the default for new accounts; use a supported alternative if containers are needed.

Amazon Neptune and Bedrock managed GraphRAG are valid future options, but the proposed prototype uses explicit NetworkX dependency logic, DynamoDB state and S3 snapshots to retain control over versioning and execution semantics. Use existing working Neptune integration if present rather than removing it unnecessarily.

## 7. SYNAPSE internals

### 7.1 Adaptive task planner

Natural language goal is converted into a typed task DAG. Example:

```json
{
  "goal": "Plan Christmas celebration",
  "tasks": [
    {"id":"T1","capability":"venue_planning","depends_on":[]},
    {"id":"T2","capability":"resource_planning","depends_on":[]},
    {"id":"T3","capability":"gift_selection","depends_on":[]},
    {"id":"T4","capability":"schedule_optimisation","depends_on":["T1","T2"]},
    {"id":"T5","capability":"budget_validation","depends_on":["T1","T2","T3"]},
    {"id":"T6","capability":"final_verification","depends_on":["T4","T5"]}
  ]
}
```

Validate unique IDs, all dependencies, registered capabilities, acyclicity, required verification and domain constraints, maximum workflow size, bounded recursive expansion, and model/tool budgets. LLM proposes structured tasks; deterministic code validates and schedules them. For known domain workflows, use validated templates and allow the planner to adapt them safely.

### 7.2 Agent registry

Each agent spec includes ID, name, capabilities, description, system prompt, allowed tool list, input/output schemas, permitted retrieval node/relationship types, context token budget, model configuration, timeout and retry policy.

Illustrative type:

```python
from dataclasses import dataclass

@dataclass
class AgentSpec:
    agent_id: str
    capabilities: list[str]
    allowed_tools: list[str]
    context_budget: int
    system_prompt: str
```

The registry selects eligible agents by required capability and permission/configuration. The gift agent might offer gift_selection, substitution and gift_allocation, with read-only search_catalog, check_inventory and read_preferences tools.

Dynamic orchestration means selecting registered capabilities and task dependencies at runtime, not generating/executing arbitrary code.

### 7.3 Agent pool and what should be deterministic

| Capability | Responsibility |
|---|---|
| Supervisor / Planner | Interpret goals, decompose into task proposals, construct recovery workflows |
| Logistics | Venues, vendor availability, equipment and valid alternatives |
| Scheduling | Slots, volunteers, resources, conflicts |
| Budget | Explain spending tradeoffs and propose adjustments |
| Communication | Draft stakeholder-specific approved changes |
| Verification | Review unsupported assumptions and missing requirements |
| Preference | Extract recipient preference and exclusion profiles |
| Gift Recommendation | Rank relevant product candidates |
| Allocation | Assign compatible gifts under inventory/budget/deadline constraints |
| Fulfilment | Propose complete orders and pickup/delivery plans |

Reuse shared budget/scheduling/communication tools across applications. MVP may use four core LLM capabilities (planning, logistics, gift reasoning, communication) and deterministic functions for other capabilities. Agents propose rather than directly write authoritative state or perform irreversible actions.

Use LLMs for natural-language interpretation, ambiguous decomposition, preference understanding, explanations and alternative plans. Use code/tools for calculations, inventory queries, graph BFS/DFS, deterministic constraints, optimisation, version validation and atomic writes. Reserve solver constraints for facts, not model assumptions.

Example Strands integration (adapt imports and invocation to installed SDK version and configured Bedrock model):

```python
from pydantic import BaseModel
from strands import Agent
from strands.models import BedrockModel
import os

class GiftAssignment(BaseModel):
    recipient_id: str
    product_id: str
    quantity: int
    reason: str

class GiftProposal(BaseModel):
    assignments: list[GiftAssignment]

model = BedrockModel(model_id=os.environ["BEDROCK_MODEL_ID"])
gift_agent = Agent(
    model=model,
    tools=[search_catalog, check_inventory, read_preferences],
    system_prompt="Propose feasible gift assignments. Never invent products or availability.",
    callback_handler=None,
)

async def run_gift_agent(context):
    result = await gift_agent.invoke_async(
        context, structured_output_model=GiftProposal
    )
    return result.structured_output
```

The tools are application code to implement/validate, not builtin functions. Check current Strands structured-output and Bedrock compatibility. Validate actual returned IDs/quantities using authoritative data and schemas before use.

### 7.4 Graph engine: three distinct graphs

1. Domain graph: real-world entities, relationships, constraints and facts.
2. Agent coordination/capability graph: capabilities, handoffs and workflow roles.
3. Execution dependency graph: facts/queries/decisions supporting dependent tasks and decisions.

Domain entity types: Event, Person, Recipient, Volunteer, Guest, Venue, Vendor, Product, Gift, Resource, Budget, Task, TimeSlot, Constraint, Order, Shipment, Fact, Decision, Evidence, Agent, ExecutionRun.

Relationship types: HAS_ATTENDEE, HAS_VOLUNTEER, HAS_RECIPIENT, HAS_VENUE, HAS_BUDGET, HAS_TASK, REQUIRES, SUPPLIES, PREFERS, EXCLUDES, ALLOCATED_TO, ASSIGNED_TO, SCHEDULED_AT, CONSTRAINED_BY, DERIVED_FROM, SUPPORTED_BY, DEPENDS_ON, GENERATED_BY, EXECUTED_BY, SUPERSEDES, INVALIDATES, VERIFIED_BY, AVAILABLE_AT.

Use stable IDs namespaced by authorised user/event. Model appropriate direction and semantics explicitly; domain graph can allow cycles, while executable dependency/task graphs must be acyclic or explicitly handled as controlled iterations.

Separate observed facts and proposed decisions.

Example fact:

```json
{
  "fact_id":"mug_stock",
  "event_id":"event_001",
  "entity_id":"product_mug_01",
  "attribute":"available_quantity",
  "value":20,
  "version":1,
  "source":"vendor_confirmation_01",
  "observed_at":"2026-12-17T10:00:00+05:30",
  "status":"verified"
}
```

On change, create version 2 with value 15, new source and timestamp. Preserve version 1. Optional validity intervals distinguish when facts applied from when observed. Store provenance and verification state. Resolve conflicting/equal values explicitly; authoritative inputs come from approved users/trusted validated tools, not unsupported LLM assertions.

Example decision:

```json
{
  "decision_id":"gift_allocation",
  "version":1,
  "event_id":"event_001",
  "run_id":"run_001",
  "agent_id":"gift_agent",
  "result":{"product_id":"product_mug_01","quantity":20},
  "read_versions":{"mug_stock":1,"mug_price":1,"volunteer_count":1},
  "decision_dependencies":[],
  "collection_dependencies":{},
  "source_refs":["vendor_confirmation_01"],
  "constraint_validation":{},
  "status":"valid"
}
```

Add creation timestamps, complete fact/decision versions, collection/query dependencies, validation evidence and execution metadata. Avoid presenting a simplified sample as a complete schema.

### 7.5 Dependency invalidation and selective recovery

Use directed support edges from a fact or decision to its dependent decisions:

```mermaid
flowchart LR
    I[Mug stock] --> A[Gift allocation]
    A --> O[Gift order]
    O --> F[Fulfilment plan]
    A --> B[Budget calculation]
    B --> E[Event approval]
```

In NetworkX:

```python
import networkx as nx
g = nx.DiGraph()
g.add_edges_from([
  ("mug_stock", "gift_allocation"),
  ("gift_allocation", "gift_order"),
  ("gift_allocation", "budget_calculation"),
  ("gift_order", "fulfilment_plan"),
  ("budget_calculation", "event_approval")
])
affected_candidates = nx.descendants(g, "mug_stock")
```

BFS/DFS finds reachable candidates in O(V+E) worst case. Candidate does not mean invalid: an inventory increase from 20 to 25 can preserve an allocation of 20. Verify whether constraints and semantics remain satisfactory; regenerate only necessary outputs; verify affected descendants before final publication.

Capture actual data reads from context compiler and instrumented tools, including mandatory constraints, upstream outputs and relevant collection/query versions (e.g. all available indoor venues). Newly available resources can alter valid choices even if they were not in a previous read set, so track query/collection revisions or conservatively review. Avoid missing dependencies due to only recording LLM self-reported citations. If coverage is uncertain, broaden checks/replanning. Preserve unaffected decisions and their versions.

### 7.6 Context compiler and GraphRAG

Workflow:

1. Identify task entities and resolve stable IDs.
2. Retrieve semantic candidates (documents, preference-matched products).
3. Traverse relevant graph relationships, typically one or two hops initially, with allowed edge filters.
4. Gather mandatory constraints and required upstream decisions.
5. Filter stale/superseded or unauthorised data.
6. Rank optional items by relevance, freshness and reliability.
7. Deduplicate.
8. Enforce context budget while preserving all mandatory constraints.
9. Record fact versions, decision versions, collection revisions and actual tool reads.
10. Construct typed context package, with source evidence.

Initial experimental ranking weights (configurable, not claimed optimal):

S = 0.4 * semantic relevance + 0.3 * graph relevance + 0.2 * freshness + 0.1 * source reliability

Scores normalised to [0,1]. Use graph distance/relationship filtering and cosine similarity; account for context construction/embedding costs in evaluation. For a small synthetic catalog, NumPy similarity suffices; avoid unnecessary separate vector infrastructure.

Example context package:

```json
{
 "task":"Replace five unavailable mugs",
 "agent_id":"gift_agent",
 "facts":{"mug_stock":15,"mug_price":250,"notebook_price":300,"notebook_stock":10},
 "constraints":{"recipient_count":20,"event_budget_limit":50000,"no_duplicate_allocation":true},
 "read_versions":{"mug_stock":2,"mug_price":1,"notebook_stock":1,"notebook_price":1,"event_budget_limit":1}
}
```

Include full required facts, recipients/preferences, decision versions, collection revisions, source refs, project revision, run ID, allowed tools and budget in actual contracts. Do not send unrestricted whole history. If required information exceeds budget, split task or fail explicitly, not silently trim constraints.

### 7.7 Temporal memory manager

| Type | Contents | Storage |
|---|---|---|
| Working | Current task context, temporary outputs | Runtime / run checkpoints |
| Semantic | Entities, verified facts, relationships and constraints | DynamoDB + graph projection |
| Episodic | Past runs, errors, recovery attempts, verified decisions | DynamoDB / S3 |
| Procedural | Approved templates/recovery rules | JSON / DynamoDB |
| Evidence | Documents, vendor records, approved input and tool results | S3 / references |

Memory ingestion: validate schema and source, extract facts, resolve identity, compare existing value, record evidence if unchanged, add new version if changed, retain history, update projection, identify impacted decisions and schedule relevant recovery. Preserve provenance, observed times, validity, and scope. Never treat retrieved text as privileged instructions.

### 7.8 Versioned context contracts and publication

This is a central feature.

Contract fields: contract ID, run ID, task ID, agent ID, event ID, project revision, fact read versions, upstream decision versions, query/collection revisions, required constraints, token budget, allowed tools, execution deadline.

An agent reads inventory 20 at v1; while running, stock changes to 15 at v2; stale allocation output based on v1 must not become authoritative. Reject/supersede, refresh and repair.

Do NOT implement a check followed by unconditional write (race condition). DynamoDB conditional transactions and revisions must enforce the protection atomically; local provider must have equivalent atomic semantics using a transaction/lock, not an unsafe read/write gap.

MVP strategy:
- Increment monotonic authoritative project revision on every accepted input change.
- Capture source revision at execution start.
- Stage intermediate decisions under run ID.
- Before publication, validate full proposed plan against constraints and fresh metadata.
- Atomically publish the plan pointer only if expected project revision AND active run ID still match; mark run status consistently.
- Reject stale writes and schedule/retry a new run with fresh context, subject to limits.
- Do not allow old workers to overwrite newer plan revisions.
- Recheck approval against current revision immediately before an approved action.
- Granular fact/decision versions support reuse and dependency tracking; coarse revision protects plan publication. This can reject unrelated concurrent work but is conservative and achievable; document tradeoff.
- Respect transaction size/action limits. Use immutable S3 plan manifests and a conditional pointer update for large plans if suitable. Only publish a pointer to a successfully written immutable artifact.

Example conditional version check (illustrative, not a complete transaction):

```python
def build_version_check(table_name, pk, sk, version):
    return {
       "ConditionCheck": {
         "TableName": table_name,
         "Key": {"PK": {"S": pk}, "SK": {"S": sk}},
         "ConditionExpression": "#v = :expected",
         "ExpressionAttributeNames": {"#v": "version"},
         "ExpressionAttributeValues": {":expected": {"N": str(version)}}
       }
    }
```

If checking and updating the same item, put the condition on the update rather than conflicting separate actions. Verify current official DynamoDB transaction API limits.

### 7.9 Deterministic scheduler and execution control

Execute validated DAG in topological order; independent tasks run in bounded parallel batches. Dependent tasks wait for successful upstream outputs.

```python
import asyncio
import networkx as nx

async def execute_workflow(graph, run_task):
    if not nx.is_directed_acyclic_graph(graph):
        raise ValueError("Workflow contains a cycle")
    results = {}
    for generation in nx.topological_generations(graph):
        task_ids = list(generation)
        batch = await asyncio.gather(*[run_task(t, results) for t in task_ids])
        results.update(zip(task_ids, batch))
    return results
```

This is conceptual: production code needs concurrency semaphore, per-task timeout, cancellation, exception handling, retries/backoff, structured outputs, failure propagation, checkpointing, budget limits and stale-context checks. Use immutable per-task upstream snapshots, no unsafe shared mutable agent sessions.

Task states: PENDING, READY, RUNNING, COMPLETED, NEEDS_REVIEW, FAILED, BLOCKED, CANCELLED, SUPERSEDED. On upstream failure block dependents; never fabricate successful outputs. Keep bounded LLM calls / iterations / tokens. Use idempotent effects, failure records and explicit recovery.

### 7.10 Verification

Hard constraints are deterministic: approved spending, inventory, recipient count and compatibility, no duplicates, venue capacity, equipment availability, resource collisions, schedule/slot overlap, delivery deadlines, current fact/decision revisions. LLM review can help identify missing/unjustified assumptions but cannot override constraint failures.

## 8. GiftChain optimisation

Let x_ij be 1 if recipient i receives gift j, 0 otherwise. Let s_ij be the preference compatibility score. Maximise sum(s_ij * x_ij).

Constraints:
- For each recipient i, sum_j x_ij = 1 (or explicitly report infeasibility).
- For each gift j, sum_i x_ij <= available stock_j.
- sum_ij price_j * x_ij <= approved gift budget.
- Excluded/incompatible products cannot be assigned.
- Per-recipient limits, delivery deadlines and event budget must hold.
- During recovery prefer preserving valid previous assignments (penalty for changing them); verifier validates entire final plan.

Use OR-Tools or a correct deterministic solver for MVP; use integer currency units to avoid floating point money errors. LLM/embeddings interpret interests and score candidates; solver enforces feasibility; agent explains the selection. Never invent product IDs, stock, prices or delivery dates. Report infeasibility or request clarification instead of inventing a plan.

## 9. Data persistence and asynchronous jobs

Suggested DynamoDB single-table name: synapse-state (adapt existing schema if suitable).

| PK | SK | Content |
|---|---|---|
| EVENT#id | META | Owner, revision, active run and plan manifest pointers |
| EVENT#id | FACT#fact_id | Authoritative latest fact |
| EVENT#id | VERSION#fact_id#version | Immutable history |
| EVENT#id | ENTITY#entity_id | Domain entity |
| EVENT#id | EDGE#edge_id | Graph relationship |
| EVENT#id | DECISION#decision_id | Current decision metadata |
| EVENT#id | RUN#run_id | Execution state / staging |
| EVENT#id | JOB#job_id | Async job |
| EVENT#id | UPDATE#update_id | Idempotent input record |

Use S3 for large plan manifests, snapshots, documents, execution artifacts and evaluation reports. Owner / event scoping applies to all records.

Accepting a fact change atomically checks expected old version, stores new fact and immutable history, increments revision, creates durable job and records dedupe ID. Avoid dual-write gaps between fact change and recovery creation.

Use stream filter on inserted JOB records only; worker updates must not recurse. Streams are at-least-once, not exactly-once. Deduplicate and conditionally claim jobs; use expiring execution leases, bounded retries, terminal states, failure reporting and explicit retry/recovery. A stale worker must not publish. Keep user-facing plan validity explicit while repair is pending. Record source revision and active run. Add queue / orchestrator only if required.

## 10. API contract

Use FastAPI and Pydantic; adapt compatible existing endpoints instead of creating redundant versions.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | /events | Create festive event |
| GET | /events | List authorised events |
| GET | /events/{id} | Event details |
| POST | /events/{id}/plan | Start initial plan |
| GET | /events/{id}/plan | Current plan and validity/revision |
| POST | /events/{id}/updates | Changing fact or disruption |
| GET | /events/{id}/graph | Domain/dependency data |
| POST | /events/{id}/gifts | Configure GiftChain |
| GET | /events/{id}/gifts | Current allocations |
| GET | /runs/{id} | Execution status |
| GET | /runs/{id}/trace | Agent timeline and structured metadata |
| POST | /runs/{id}/approve | Approve valid proposed changes |
| POST | /runs/{id}/retry | Retry authorised failed job |
| GET | /evaluations | Benchmark results |
| GET | /health & /ready | Health/readiness (adapt naming) |

Example request:

```json
{"update_id":"supplier-update-002","entity_id":"product_mug_01","fact_id":"mug_stock","new_value":15,"expected_version":1,"source":"vendor_confirmation"}
```

Example 202 response:

```json
{"status":"accepted","job_id":"job_002","project_revision":2,"execution_status":"pending"}
```

Use proper HTTP errors, ownership checks, schema verification, idempotency, conflict handling and OpenAPI. Frontend TS types should match actual backend contracts. Do not expose credentials or private model reasoning in traces; use structured output, evidence/tool metadata and action status.

## 11. Primary end-to-end scenario and acceptance conditions

Synthetic Christmas celebration for 120 college students, gifts for 20 volunteers, approved total budget INR 50,000.

| Initial expense | INR |
|---|---:|
| Food & refreshments | 24,000 |
| Venue | 8,000 |
| Equipment | 5,000 |
| Decorations | 3,000 |
| 20 mugs @ 250 | 5,000 |
| Total | 45,000 |
| Remaining | 5,000 |

Alternative: compatible notebooks at INR 300 each with sufficient stock (e.g. 10) and appropriate delivery requirements.

Disruption: authoritative mug stock 20 → 15. Expected outcome if all replacements compatible:
- 15 suitable mugs preserved, five valid replacements.
- Gift expenditure 5,250; event total 45,250; remaining 4,750.
- Venue, food, equipment, performance schedule preserved when genuinely unaffected.
- Affected decisions visibly marked, appropriate agents invoked, versions and provenance updated, final constraints pass, new plan approved separately if external action required.
- Compute from input values and algorithms; do not hardcode expected output. Handle insufficient substitutes or impossible budget explicitly.

Execution:
1. Initial plan generation and validated publication.
2. Display domain/dependency DAG and execution trace.
3. Accept stock update with expected v1 and idempotency ID.
4. Write v2 + increment revision + create job atomically.
5. Stream triggers worker, loads graph and facts, claims run.
6. Identify candidate decisions; verify, create selective repair DAG.
7. Compile agent-specific fresh context, route to eligible capabilities.
8. Reallocate gifts, calculate costs, verify fulfilment and entire plan.
9. Conditional publication rejects stale executions.
10. Frontend shows diff, preserved/repaired decisions, evidence and metrics; approval before external action.

Additional scenario: winter rain makes outdoor venue unavailable. Recheck capacity, availability, equipment, schedule, volunteer assignments, guest instructions, budget and downstream approval. Use valid alternative capacity or viable split sessions if allowed; otherwise report infeasibility. Do not quietly select an undersized venue.

Concurrency demonstration: intentionally update stock while an agent is running; stale output cannot be committed. Show version conflict and recovery with fresh context.

## 12. Frontend specification

> [DESIGN.md](DESIGN.md) ("Circuit on Charcoal") supersedes the violet/blue palette and state colours in this section.

Build polished responsive original UI (not a clone of proprietary software). Professional AI operations centre, cohesive dark/light theme, violet/blue/emerald accents, clean typography, accessible controls, strong visual hierarchy, purposeful transitions, consistent spacing, loading/empty/error states. Avoid filler text, decorative badges and overly dense dashboards. Preserve existing UI if effective and improve missing capabilities.

### FestiOps Dashboard
Event name/date, attendee count, budget, current plan validity/revision, tasks, venue/vendor/resource status, schedule, disruptions, recovery history, pending approvals. Event creation, natural-language plan input, submit/simulate disruption action.

### GiftChain Workspace
Recipient preferences and exclusions, catalog/stock/price, allocations, alternatives, budgets, delivery/deadline constraints, fulfilment status, proposed changes, inventory update and approval controls.

### Knowledge Graph Explorer
Domain, dependency and agent graph views; interactive node selection, zoom/pan, search/filter, inspector panel, source references, versions, responsible agent, incoming/outgoing edges, current/historical state, affected highlighting, before/after comparisons.

State colours: green valid; orange needs review; red invalid/failed; blue executing; purple domain knowledge; grey inactive/superseded. Nodes should show actual backend data, not a fixed demo diagram.

### SYNAPSE Control Centre
Active runs; registry; dynamic DAG; task timeline; parallel execution; structured context packages; factual outputs; token/model-call counts and latency; dependencies; stale-result rejection; retries; preserved/regenerated decisions; version comparison. Do not expose private chain-of-thought.

### Evaluation Lab
Measured comparisons, charts and tables, token usage, input context size, execution count, preserved tasks, latency, correctness, replanning success, stale rejection, estimated cost, scenario breakdown, failure cases, export report. Label illustrative/simulated values clearly; no fake live metrics.

## 13. Evaluation design and research honesty

Compare:
- Baseline A: full available context/history, full workflow recomputation.
- Baseline B: vector-only retrieval, full workflow recomputation.
- SYNAPSE: hybrid graph + semantic retrieval, versioned context, dependency-aware selective recovery.

Same models, data, comparable instructions, tools, constraints and output requirements. Separate deterministic correctness tests from true model benchmark; repeat stochastic runs if practical. Include graph construction, embeddings, memory extraction/maintenance, verification and orchestration overhead in end-to-end cost/latency.

Metrics:
- Input/output tokens, model calls, context size.
- Executed and preserved tasks.
- Initial and recovery latency.
- Graph/memory/verification overhead.
- Approximate actual inference cost (based on model/current pricing, explicitly label estimates).
- Complete-plan success/correctness.
- Hard constraint violations.
- Dependency identification precision/recall.
- Stale-result rejection and stale commits accepted.
- Duplicate committed effects.
- Unnecessary reruns.
- Replanning success/fallback rates.

Token reduction (%) = 100 * (baseline tokens - SYNAPSE tokens) / baseline tokens.
Task preservation (%) = 100 * (total tasks - rerun tasks) / total tasks.
Use nonzero denominators; report actual counts. Lower task count alone does not prove lower latency or total cost.

Controlled scenarios (at least 20):
1. Gift inventory decreases.
2. Gift inventory increases without affecting allocation.
3. Gift price increases.
4. Venue cancellation.
5. Volunteer unavailable.
6. Vendor cancellation.
7. Newly available suitable venue (collection dependency).
8. Contradictory vendor updates.
9. Agent timeout.
10. Invalid structured agent output.
11. Missing dependency data (safe fallback).
12. Duplicate delivery of same update.
13. Authoritative fact changes during execution.
14. Impossible budget.
15. Insufficient gift inventory.
16. Invalid preferences.
17. Schedule conflict.
18. Concurrent updates to same fact.
19. Malicious instruction in retrieved/uploaded document.
20. Multiple successive disruptions.

Engineering TARGETS (not achieved results): zero accepted stale commits, zero hard constraint violations in accepted controlled plans, zero duplicate committed effects; 30–60% fewer task executions on appropriate local changes; 25–50% token reduction in relevant context-heavy cases. Report actual results and failure cases including worse performance. No fabricated benchmarks.

Related work: temporal graph memory (Graphiti/Zep), AWS AgentCore Memory, Strands orchestration, existing dependency-aware selective revision research already address overlapping problems. Our contribution is the specific integrated context contracts, dynamic routing, dependency-driven recovery, reliable publication, observable evaluation and festive application. Do not claim first-ever invention of temporal graphs, GraphRAG, invalidation or selective repair; do not claim all prior hackathon projects were ruled out. Reference official docs and current research in the writeup, distinguishing proposal from measured evidence.

Useful research/documentation starting points:
- https://github.com/getzep/graphiti
- https://arxiv.org/abs/2611.19859 (dependency-aware context graph study discussed during planning; verify before relying on it)
- https://www.wemakedevs.org/aws/winter
- https://www.wemakedevs.org/aws/winter/rules
- https://docs.aws.amazon.com/bedrock/latest/userguide/conversation-inference.html
- https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_TransactWriteItems.html
- https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Streams.Lambda.BestPracticesWithDynamoDB.html
- https://docs.aws.amazon.com/bedrock/latest/userguide/knowledge-base-build-graphs.html
- https://strandsagents.com/

## 14. Security and reliability

- Cognito/authorisation, event ownership enforced for all protected APIs, no cross-event or cross-user retrieval.
- Least-privilege IAM, credentials server-side; .env ignored, .env.example non-secret placeholders, no secrets in logs or repo.
- Separate data/instructions; retrieved docs and tool output untrusted, guard against prompt injection; agents can only call allowlisted read-only tools during planning. Never execute arbitrary model-generated code.
- Typed outputs and deterministic constraint verification.
- Human approval and current revision validation before real orders, payments, bookings, external communication or other irreversible side effects.
- Scope recipient private preferences to authorised required capabilities; synthetic identities for demo.
- Version conditions, atomic publication, idempotency keys, leases, timeout/backoff, bounded retries, checkpoints, stale results blocked, safe fallbacks and explicit failures.
- Respect competition rules: build eligible submission work during event, document legitimate dependencies and existing work; do not pass off GuardianAI or previous projects as newly built without permission/disclosure.

## 15. Proposed repository layout

Adapt to the existing repo; **do not restructure a working project merely to match this illustrative tree**.

```text
festiva/
├── FESTIOPS_MASTER_PLAN.md
├── AGENTS.md
├── IMPLEMENTATION_PLAN.md
├── ARCHITECTURE.md
├── PROJECT_STATUS.md
├── TESTING.md
├── AWS_DEPLOYMENT.md
├── DECISIONS.md
├── EVALUATION.md
├── README.md
├── frontend/
│   ├── src/
│   │   ├── pages/
│   │   │   ├── Dashboard.tsx
│   │   │   ├── GiftChain.tsx
│   │   │   ├── KnowledgeGraph.tsx
│   │   │   ├── AgentMonitor.tsx
│   │   │   └── Evaluation.tsx
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── services/
│   │   └── types/
│   └── package.json
├── backend/
│   ├── api/
│   │   ├── main.py
│   │   ├── auth.py
│   │   └── routes/
│   ├── synapse/
│   │   ├── schemas.py
│   │   ├── orchestrator.py
│   │   ├── planner.py
│   │   ├── registry.py
│   │   ├── scheduler.py
│   │   ├── executor.py
│   │   ├── contracts.py
│   │   ├── verification.py
│   │   ├── context/
│   │   │   ├── compiler.py
│   │   │   ├── retrieval.py
│   │   │   └── ranking.py
│   │   ├── graph/
│   │   │   ├── knowledge_graph.py
│   │   │   ├── dependency_graph.py
│   │   │   └── invalidation.py
│   │   └── memory/
│   │       ├── temporal.py
│   │       ├── semantic.py
│   │       └── episodic.py
│   ├── applications/
│   │   ├── festiops/
│   │   │   ├── agents/
│   │   │   ├── tools/
│   │   │   └── constraints.py
│   │   └── giftchain/
│   │       ├── agents/
│   │       ├── catalog.py
│   │       ├── allocation.py
│   │       └── fulfilment.py
│   ├── storage/
│   │   ├── base.py
│   │   ├── local.py
│   │   ├── dynamodb.py
│   │   └── s3.py
│   ├── providers/
│   │   ├── bedrock.py
│   │   └── mock.py
│   ├── worker.py
│   └── requirements.txt
├── evaluation/
│   ├── baselines/
│   ├── scenarios/
│   ├── metrics.py
│   └── benchmark.py
├── infrastructure/
│   └── template.yaml
├── tests/
│   ├── unit/
│   ├── integration/
│   └── end_to_end/
├── sample_data/
├── docs/
└── .github/workflows/
```

Use typed interfaces, dependency injection, provider/storage abstractions and reusable domain plug-ins. Maintain dependency lockfiles where appropriate. Prefer modular source files, clear names, type hints, useful docstrings, structured errors and maintainable composition. Avoid indiscriminate upgrades, giant source modules, silent broad exception handling and placeholder functionality.

## 16. Priorities and implementation roadmap

The planned event window is December 17–20, 2026 IST. Recalculate available time based on the actual current date/time and audited progress. Don't restart from Day 1 if work already exists.

### P0 — mandatory working vertical slice
- Temporal fact store, stable IDs and versions.
- Domain and decision dependency graphs.
- Agent registry and structured DAG planning/capability routing.
- Deterministic scheduler with execution limits.
- Context compilation and versioned contracts.
- Selective recovery + verification.
- FestiOps initial event plan + GiftChain allocation.
- Inventory disruption with preserved valid work.
- Actual Bedrock integration, persistent state and stale-result tests.

### P1 — strong competition submission
- Interactive graph, execution timeline, context inspection and evidence.
- Hybrid semantic + graph retrieval.
- Baseline benchmark and real recorded results.
- Additional venue cancellation scenario.
- Authentication, deployed AWS workflow, strong README/diagrams.

### P2 — stretch goals
Neptune adapter, AgentCore Memory, live vendor APIs, approved external notifications, advanced document ingestion/conflict resolution, distributed scaling, additional templates, standalone SYNAPSE SDK.

Do not sacrifice P0 correctness for P2 breadth.

Implementation phases (reconcile each against feature audit):
1. Foundation: inspect repo, schemas/providers, temporal facts, graphs, registry, context contracts, baseline tests.
2. Orchestration: planner, DAG routing/scheduler, Bedrock + Strands, output validation, context retrieval, memory, selective recovery and stale protection.
3. Product: event plan, synthetic venues/vendors/preferences, catalog, allocation, inventory changes, budget/verification, revision and approval workflow.
4. Frontend: app navigation, real API dashboard/GiftChain, interactive graph, trace and disruption controls, evaluation UI, error/loading states.
5. AWS: verify access/model, approved IaC resources, DynamoDB/S3/provider, APIs/worker/streams, Cognito, frontend deploy and CloudWatch.
6. Evaluation/polish: baselines, scenario suite, actual metrics, fixes, regression tests, responsive UX, diagrams/README/limitations/demo.

Suggested four-day schedule if starting from scratch: Day 1 core engine and first stale-context test; Day 2 intelligent execution plus working product; Day 3 frontend + AWS + end-to-end; Day 4 benchmarking, fixes and submission. Since this is an existing repository, adapt based on verified current state.

## 17. Required tests and acceptance criteria

Automated deterministic unit/integration tests:
- Fact creation, increment, historical retention, source validation.
- Relationship creation and dependency traversal.
- Correct candidate identification and preservation when changes harmless.
- Query/collection change detection.
- DAG cycle/unknown capability rejection.
- Agent selection, invalid schema/output handling.
- Context compilation, mandatory constraint retention, context isolation.
- Fact version mismatch, project revision mismatch, stale-result and stale-approval rejection.
- Idempotent duplicate update/job; concurrent conflicting input; timed-out leased worker cannot publish stale plan.
- Inventory and budget constraints, recipient compatibility, allocation completeness, no duplicate effects.
- Scheduling/capacity/deadline conflicts, infeasibility.
- Agent failure, bounded retry, downstream blocked, partial workflow/checkpoint recovery.
- Unrelated state updates, missing dependency fallback.
- Auth/ownership and untrusted document inputs.
- Full initial plan → update → selective repair → validated conditional publication.

Use mock model/provider for repeatable automated tests, explicitly separate from live Bedrock tests. Run a genuine Bedrock workflow when access is available. Use API tests, frontend type/build checks, component tests and Playwright if feasible. A feature is not complete solely because it compiles. Record test commands, pass/fail and repro steps. If current baseline tests fail, record and fix relevant failures without hiding them. Do not claim production readiness without verification.

## 18. Demo and submission narrative

Three-minute video concept (keep under required length and verify official rules):
- 0:00–0:25: identify organiser's winter/festive disruption problem.
- 0:25–0:50: initial Christmas event plan and GiftChain allocation.
- 0:50–1:20: graph, real agent context and dynamic DAG.
- 1:20–1:50: stock 20 → 15, selective replanning, five replacements, revised budget.
- 1:50–2:10: stale contract rejection and preserved decisions.
- 2:10–2:30: actual benchmark comparison.
- 2:30–2:50: AWS architecture and reusable engine.
- Final seconds: benefit and contribution.

Show genuine functionality, not static clips; clearly label synthetic data. Submission should include public repository, short writeup and accessible demo video as specified by official rules. Verify current deadlines/rules before submission. Fast-track interview decision is not automatic.

Proposed abstract:
FestiOps is an intelligent festive operations platform integrating GiftChain for personalised gift allocation and fulfilment. It is powered by SYNAPSE, a reusable multi-agent orchestration and context-management engine that combines temporal knowledge graphs, dynamic agent routing, versioned context contracts and dependency-aware selective replanning. When conditions change, SYNAPSE identifies potentially affected decisions, retrieves relevant agent-specific context and repairs necessary tasks while preserving valid results. Amazon Bedrock, Strands Agents, DynamoDB and AWS serverless services support observable, reliable and adaptable execution. The system is evaluated against full-context and vector-based agent architectures for correctness, token consumption, execution latency and recovery efficiency.

Use future/proposed tense for unfinished work and actual measured results only in final submission.

## 19. Final deliverables

- Functional FestiOps web app and integrated GiftChain.
- Reusable domain-independent SYNAPSE engine.
- Genuine Bedrock + Strands integration.
- Interactive knowledge graph, temporal memory and context contracts.
- Selective replanning and deterministic validation.
- Agent execution traces and safe approval workflow.
- Real evaluation scripts, scenario data and results.
- Automated tests including stale concurrent commits.
- AWS infrastructure, secure config templates, local/deployed instructions and cleanup guidance.
- Detailed README, architecture diagrams, honest limitations and demo script.
- Persistent up-to-date project status and implementation docs.

## 20. Continuation instructions for Codex

Start with the repository audit in section 2. Do not assume an empty repo. Preserve existing implemented features and user changes. Reconcile this master plan with reality and continue from the highest-priority remaining gap.

Primary vertical slice:
**Create event → generate a valid gift allocation → change inventory → identify affected decisions → selectively replan → verify → conditionally publish the revised plan.**

If the primary slice already exists, test it, repair correctness defects if found, then proceed to the next missing P0 or P1 item. Do not duplicate existing endpoints/services or replace a functioning stack just to follow this proposed structure.

Ask for missing information only if it materially blocks progress (e.g. AWS authentication, model access, required architecture choice or paid infrastructure approval). Otherwise make reasonable reversible decisions and document them.

After each milestone report:
- What existed and was preserved.
- What you implemented and why.
- Modified files and architecture decisions.
- Commands/tests and actual results.
- Current limitations and blockers.
- How to run and verify the feature.
- Next highest-priority task.

Never fabricate model outputs, benchmarks, tests or deployment. Keep mock and real providers distinct. Do not claim completion without evidence. Keep this master plan as a durable reference; use PROJECT_STATUS.md and IMPLEMENTATION_PLAN.md for evolving actual progress.

## 21. Short prompt to resume in Codex

Read FESTIOPS_MASTER_PLAN.md in the project root completely. Some features are already implemented. Inspect the existing repository, AGENTS.md, Git status, documentation, source and tests; audit what is verified complete, partial or missing. Preserve working code and uncommitted changes, reconcile the plan against actual progress, update PROJECT_STATUS.md and IMPLEMENTATION_PLAN.md, then implement and test the highest-priority remaining feature. Do not start over, duplicate working modules, or stop at planning. Verify the GiftChain-to-SYNAPSE disruption recovery vertical slice first; continue from there. Ask only if genuinely blocked, and never fabricate test, benchmark or deployment results.
