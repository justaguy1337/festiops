# FestiOps, GiftChain and SYNAPSE

**Judge walkthrough:** [SUBMISSION.md](SUBMISSION.md) includes setup, architecture, measured results and a three-minute recording script. Local natural-language planning recognises supported event goals and optionally adds a guest brief to the registered DAG. Confirm numeric requirements in the creation form. GiftChain now supports editing existing recipient preferences and existing product prices.

## Stretch-goal local tools

In **Event**, choose an event template at creation. The resource inventory editor accepts event-specific venue alternatives, caterers and equipment; existing stock edits remain in GiftChain. Select the shared option to propagate resource changes to the owner's dated events and seed future dated events. Multiple equipment units become distinct reservable IDs. Each saved resource change queues a versioned repair. Notifications show new job transitions and can be marked as read. In **Review a document**, upload TXT, Markdown, CSV (`field,value` columns) or a text-based PDF with labelled `attendees`, `budget_inr` or `start` values. Preview is read-only; accept a specific observation to submit a revision-checked edit with its document digest and page number.

The independent SYNAPSE SDK can be built with `python -m pip wheel ./sdk --no-deps -w build/sdk` and installed from the wheel. Run `sdk/example.py` to see a shipping workflow without FestiOps. The public API includes graph and memory providers and a revision-fenced workflow repository. See [AWS deployment](AWS_DEPLOYMENT.md) for optional provider configuration and the scope of live verification.

In **Booking and notification requests**, queue a request against a published plan, approve it explicitly, then choose **Deliver locally**. The local provider returns a deterministic simulated receipt. An injected vendor or notification transport can use the same approval and idempotency path once its real API is configured.

Dated events also reserve venues for the fixture's 90-minute event window. Venue capacity, availability, opening and closing times and costs participate in the deterministic checks; the actual event-duration model remains fixture-based. Run `python -m festiops.scale` for a repeatable concurrent initial-plan and stock-repair measurement.

FestiOps is a local festive-event recovery prototype. GiftChain plans gifts for a synthetic volunteer roster. SYNAPSE tracks dependent decisions and repairs only the affected parts of the plan.

```powershell
python -m pip install -e ".[test]"
python -m festiops.demo
```

The demo reduces mug stock from 20 to 15, assigns five replacements and updates the budget and fulfilment while preserving the venue and schedule.

The browser also supports an offline venue cancellation. Create a 120-attendee event and publish the initial plan. In the **Event** workspace, choose **Cancel current venue**. The Community hall seats 130 and the updated total is INR 46,500. Venue, schedule and budget rerun while allocation and fulfilment keep the existing gifts. Cancel the Community hall to see the 90-seat Seminar room rejected and the prior revision retained as the last published plan.

For an offline volunteer cancellation, create a fresh 120-attendee event with 20 volunteers and run its initial plan. In **Event**, pick a volunteer assigned to a duty and report the cancellation. The remaining roster covers the duty, GiftChain allocates 19 mugs and the event total drops to INR 44,750. The latest run in **SYNAPSE** shows schedule, allocation, budget and fulfilment executed, with venue reused. The fixture keeps the attendee count at 120 because the cancellation affects the support roster.

For offline vendor and equipment scheduling, create a fresh 120-attendee event and run its initial plan. In **Event**, mark Campus Catering unavailable to switch dinner service to Community Kitchen. Mark Projector A unavailable to move check-in to Projector C while the stage keeps Projector B. Each repair reruns schedule and budget and preserves venue and gifts. Mark Projector C unavailable to see why the overlapping 17:45–18:15 and 18:00–18:45 slots cannot share Projector B. FestiOps keeps the last published revision visible. The vendor and equipment inventory is synthetic.

## Start and stop locally

Install the Python and frontend dependencies once. From the repository root, start the API, deterministic SQLite worker and Vite together:

```powershell
python -m festiops.local
```

Open [FestiOps](http://localhost:5173/). Press **Ctrl+C** in the launcher terminal to stop all three services. The launcher also stops its other services if one exits unexpectedly. If port 8000 or 5173 is occupied, it reports the conflict instead of stopping an existing process.

For separate development terminals, the OpenAPI console is at [localhost:8000/docs](http://127.0.0.1:8000/docs).

```powershell
python -m uvicorn festiops.api:create_app --factory --host 127.0.0.1
python -m festiops.worker
```

In a third terminal, start the local dashboard with Node 22.12+ and npm.

```powershell
cd frontend
npm ci
npm run dev
```

## Routes and workspace tour

- [`/`](http://127.0.0.1:5173) is the landing page. Its recovery demo runs offline from recorded fixture results in `frontend/src/landing/evaluation.json`.
- [`/demo`](http://127.0.0.1:5173/demo) is the operator dashboard. It needs the API and worker. The URL keeps the event and workspace, for example `/demo?event=<id>#graph`, so reloads and links return to the same view. Vite dev and preview serve `index.html` for `/demo`; static hosting needs the rewrite in [AWS deployment](AWS_DEPLOYMENT.md).

The dashboard has five workspaces:

- **Event** (`#event`): the published plan, the disruptions (venue cancellation, volunteer cancellation, supplier unavailable, schedule edit), planning inputs, event details (volunteer count and date), recent recoveries, the approval line and Delete event. **Rename** sits beside the event title.
- **GiftChain** (`#giftchain`): allocations, the pickup slot, recipients with their preferences and limits, the before-and-after allocation diff and the stock update form.
- **Graph** (`#graph`): Tasks, Catalog and Agents views with search, a relation filter, a keyboard node list, an inspector, affected-task highlighting and layout by topological batch.
- **SYNAPSE** (`#synapse`): jobs with cancel, the latest run with approve and retry, the batch timeline, context packages, the agent registry, model usage and run history with comparison and evidence.
- **Evaluation Lab** (`#lab`): runs the deterministic evaluation and shows a paired-bar chart, the scenario table, publication checks and a JSON download.

If a workspace fails to render, an error boundary keeps the header and the other workspaces usable.

Create an event with `POST /events`, enqueue its initial plan with `POST /events/{id}/plan`, then poll `GET /runs/{job_id}`. To replay the stock disruption, send this JSON to `POST /events/{id}/updates` after initial publication.

```json
{"update_id":"supplier-002","entity_id":"mug","fact_id":"catalog/mug","expected_version":1,"new_value":15,"source":"vendor confirmation"}
```

`GET /events/{id}/plan` reports the last published plan and its current validity. `GET /events/{id}/gifts` includes the recipient assignments. `GET /runs/{id}/trace` shows regenerated, revalidated and reused tasks with their contracts. Local approval records intent without purchasing or sending anything.

The local API uses a single synthetic organiser, fixture catalog and SQLite. Set `FESTIOPS_DB` to use a separate database. Use `--bedrock` on the worker for live inference when account access is configured. See [testing](TESTING.md), [architecture](ARCHITECTURE.md), [AWS status](AWS_DEPLOYMENT.md), and [roadmap](ROADMAP.md).

## Local planning controls

- **GiftChain** chooses the lowest-cost compatible gift mix, then prefers requested SKUs among equally priced mixes. For the selected mix, it preserves prior compatible recipient assignments after preferences and breaks ties in stable roster and catalog order. The budget decision checks the exact combined event and gift cost before publication. The event API accepts a custom roster using `recipients` with IDs, preferred or excluded SKUs, and optional unit-price limits.
- **Event** lets you edit the event start, budget and headcount or change a specific vendor or equipment slot. All edits create versioned inputs and queue a repair. Enter an event date when creating an event to share resources with other dated events in the same workspace. Undated events retain the isolated demo inventory. **Event details** changes the volunteer count or the date later; either queues a repair that reruns only the dependent tasks, and a new date releases the old date's vendor bookings. **Rename** changes only the name, with no new revision or rerun. **Delete event** asks you to type the name, removes the event with its runs, updates and bookings, and is refused while a job is pending or running: cancel it in SYNAPSE first. The same actions are `PATCH /events/{id}` with `{"name"}`, `POST /events/{id}/detail-edits` with `update_id`, `expected_revision`, `source` and `volunteer_count` and/or `event_date` (`null` clears it), and `DELETE /events/{id}`.
- **SYNAPSE** lets you cancel a pending or running job and retry a cancelled or failed job. The deterministic worker accepts task results for up to 30 seconds by default. Change that with `--task-timeout`. A late task may finish its local computation, but its output cannot publish after cancellation, timeout, or lease loss. Retry or lease recovery can reuse completed task batches from the same input snapshot.
- **SYNAPSE → Run history** shows the recorded fact versions and sources for a published decision. **Evaluation Lab** runs the fixtures and downloads the local JSON report. Model usage reads `Not measured: local deterministic provider` because local inference is deterministic.
