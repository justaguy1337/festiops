# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: a campus event organiser (for example, running a college club event) who has published a plan and is now handling late disruptions: a venue cancels, a vendor or projector becomes unavailable, a volunteer drops out, or gift stock falls. Their job is to learn what broke, trust what still holds, approve a repaired plan and move on.

Evaluating audience: WeMakeDevs AWS Winter Hacks 2026 judges. They see the organiser's real recovery workflow, not a separate demo path. Future UI work serves the organiser first.

## Product Purpose

FestiOps plans festive events and recovers them from disruption. GiftChain plans, allocates and tracks gifts for the event's volunteer roster. SYNAPSE, the domain-independent engine underneath, records what each decision read and repairs only the decisions a change actually invalidates.

Success means a disruption is answered with a correct, feasible plan in which genuinely unaffected decisions are visibly preserved. The last valid plan stays readable until a repair publishes, and infeasibility is reported rather than hidden.

## Positioning

Selective recovery leads. After any change, FestiOps shows exactly which decisions became invalid, which were rerun and which were reused, and why, traced to versioned facts and their sources. A generic planner reruns everything or leaves the organiser to discover the dependencies by hand.

Safe publication is the trust guarantee beneath it: a stale, late, cancelled or lease-lost result can never replace the last valid plan, and approval checks the same revision it shows.

Tagline: "SYNAPSE — Intelligence that adapts when reality changes."

## Operating Context

- Local operator dashboard (React, TypeScript, Vite) served from `frontend/`, talking to a FastAPI API and a leased worker over SQLite. An AWS path (DynamoDB Streams, Lambda, SAM) exists and is verified offline only.
- Core workflow: create an event, run the initial plan, report a disruption, watch the repair job, inspect the run trace and graph, compare against the prior run, then approve.
- Dashboard areas in use: Overview (event inputs, volunteer roster, vendors and equipment), GiftChain stock updates, the dependency graph, Run trace (cancel and retry), Run history with historical contracts, and the Evaluation Lab with a JSON report download.
- Jobs are asynchronous: the UI polls run status, and a published plan can be visibly stale while a repair is pending.

## Capabilities and Constraints

- Disruptions supported today: gift stock change, venue cancellation, volunteer cancellation, vendor and equipment unavailability, edits to event start, budget, headcount and individual slots.
- Every input change is a new fact version with a source; old versions stay visible as historical evidence.
- Agent and model output is untrusted. Only validated proposals publish, and hard constraints (budget, capacity, stock, resource collisions, slot overlap) are checked deterministically.
- Approval records local intent only. Nothing is purchased or sent.
- Inference is deterministic and mocked locally; Bedrock is optional and must be labelled when used. Mocked inference must always be identifiable as such.
- Terminology: event, plan, revision, published plan, run, job, lease, fact, fact version, decision, context contract, regenerated / revalidated / reused tasks, GiftChain allocation, fulfilment.
- Open: hosted API routing, Cognito ownership checks, S3 artifacts and a live AWS deployment are not done.

## Brand Commitments

- Names: FestiOps (the product), GiftChain (gifting), SYNAPSE (the engine). Keep all three distinct; SYNAPSE stays domain-independent.
- Original UI, not a clone of proprietary software. No filler text, decorative badges or overly dense dashboards.
- Graph and decision states carry fixed meanings: valid, needs review, invalid or failed, executing, domain knowledge, inactive or superseded. The master plan (§12) pairs them with colours; treat that pairing as a product commitment.
- Never expose private model reasoning in traces; show structured outputs, evidence and action status.

## Evidence on Hand

- Synthetic fixtures only: organiser, volunteer roster, gift catalog, venues, vendors and equipment. Currency is INR.
- Reproducible scenarios: mug stock 20 → 15 with five replacements; venue cancellation to the 130-seat Community hall (INR 46,500) and rejection of the 90-seat Seminar room; volunteer cancellation (19 mugs, INR 44,750); catering and projector swaps.
- The Evaluation Lab produces measured, locally generated reports. There are no real users, testimonials, press, pricing or live AWS metrics; do not invent them, and label any illustrative values.

## Product Principles

1. Correctness before efficiency. When safe selective recovery can't be shown, fall back to a broader replan or report infeasibility.
2. Show the reason, not just the result: every changed or preserved decision points to the facts and versions behind it.
3. The last valid plan is never silently lost or replaced.
4. Honest labelling: mocked inference, synthetic data and estimates are always named as such.
5. Approval is separate from computation, and external actions are separate from both.

## Accessibility & Inclusion

WCAG 2.2 AA: contrast, full keyboard operation, visible focus, labelled controls, and state shown by text or shape as well as colour.
