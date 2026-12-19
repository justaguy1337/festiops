import { useEffect } from 'react';
import type { ReactNode } from 'react';
import Circuit from './Circuit';
import Mark from '../Mark';
import { EVALUATION } from './scenarios';
import { outcomeText } from '../evaluation';
import '../theme.css';
import './landing.css';

const NAV = [['#demo', 'Try it'], ['#how', 'How it repairs'], ['#results', 'Results'], ['#pricing', 'Pricing'], ['#faq', 'FAQ']];

function Section({ id, title, intro, children }: { id: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return <section id={id} aria-labelledby={`${id}-title`} className="border-t border-rule">
    <div className="mx-auto max-w-[1344px] px-5 pt-20 pb-6 sm:px-8 lg:grid lg:grid-cols-12 lg:gap-8 lg:pt-28">
      <h2 id={`${id}-title`} className="caps-head m-0 text-[clamp(1.6rem,3vw,2.4rem)] leading-tight font-medium lg:col-span-6">{title}</h2>
      {intro && <div className="mt-5 max-w-[60ch] text-ivory lg:col-span-5 lg:col-start-8 lg:mt-1">{intro}</div>}
    </div>
    {children}
  </section>;
}

const STEPS = [
  ['Detect', 'You report a change. It becomes a new fact version with its source; the old version stays on record.', 'venue_available v1 true → v2 false · organiser report'],
  ['Trace', 'SYNAPSE follows the recorded reads: which decisions used that fact, directly or through another decision.', 'Venue, schedule and budget read it. Allocation and fulfilment did not.'],
  ['Repair', 'Only the traced decisions rerun, against a detached snapshot. Deterministic checks hold budget, capacity, stock and bookings.', 'Community hall, 130 seats for 120 attendees, INR 46,500'],
  ['Publish', 'The worker writes the new revision only while its lease, revision and run still match. Anything late or cancelled is refused.', 'Revision published. A cancelled worker cannot publish.'],
] as const;

const PARTS = [
  ['Selective replanning', 'Reruns the tasks whose inputs changed and reuses the rest from the same input snapshot.', 'synapse/engine.py'],
  ['Temporal knowledge graph', 'Facts keep every version, source and time. Run history shows which version each decision read.', 'synapse/models.py'],
  ['GiftChain optimisation', 'Chooses the lowest-cost compatible gift mix, then matches recipients with a deterministic min-cost flow that keeps earlier assignments where it can.', 'festiops/giftchain.py'],
  ['Resource scheduling', 'Books catering and equipment without collisions. Overlapping slots that cannot be covered are refused, never double-booked.', 'festiops/logistics.py'],
  ['Versioned context contracts', 'Each task records the fact and decision versions it consumed. A stock-only change can revalidate a contract without rerunning the task.', 'synapse/models.py'],
  ['Safe publication', 'Publication is fenced by lease token, lease expiry, source revision and active run, in SQLite locally and DynamoDB on the AWS path.', 'festiops/store.py · dynamo.py'],
] as const;

function TaskCells({ executed, total }: { executed: number | null; total: number }) {
  if (executed === null) return <span className="caps text-[13px] text-dim">not published</span>;
  return <span className="flex items-center gap-1.5" aria-label={`${executed} of ${total} tasks`}>
    {Array.from({ length: total }, (_, index) => <span key={index}
      className={`size-3 border ${index < executed ? 'border-forest bg-forest' : 'border-wire'}`} />)}
    <span className="ml-2 font-mono text-sm">{executed}</span>
  </span>;
}

const executed = (outcome: { executed?: number }) => typeof outcome.executed === 'number' ? outcome.executed : null;

function Results() {
  const rows = EVALUATION.results;
  const published = rows.filter((row) => row.selective.published);
  const sum = (key: 'selective' | 'full_recompute') => published.reduce((total, row) => {
    return total + (executed(row[key]) ?? 0);
  }, 0);
  const agreed = rows.filter((row) => row.equivalent).length;
  return <Section id="results" title={`${rows.length} disruptions, two strategies`}
    intro={<>
      <p className="m-0">Each fixture runs twice on identical facts: selective recovery, and a full rerun that drops every prior decision.
        Both reached the same outcome in {agreed} of {rows.length}. Across the {published.length} that published a plan, selective
        recovery ran {sum('selective')} tasks where the full rerun ran {sum('full_recompute')}. The other {rows.length - published.length} were
        refused by both, and the previous plan stayed published every time.</p>
      <p className="mt-4 mb-0 text-sm text-dim">Source: <code className="font-mono">python -m festiops.evaluate</code>, provider “{EVALUATION.provider}”.
        Task counts only; single local timings are not a latency or cost claim. The vector-only baseline and token accounting are still pending.</p>
    </>}>
    <div className="mx-auto max-w-[1344px] px-5 pb-24 sm:px-8">
      <div className="overflow-x-auto border-y border-rule">
        <table className="w-full min-w-[46rem] border-collapse text-left text-[15px]">
          <caption className="sr-only">Evaluation Lab fixture results: tasks executed by selective recovery and by full recomputation</caption>
          <thead><tr className="caps text-[13px] text-dim">
            <th scope="col" className="py-4 pr-6 font-medium">Disruption</th>
            <th scope="col" className="py-4 pr-6 font-medium">Selective</th>
            <th scope="col" className="py-4 pr-6 font-medium">Full rerun</th>
            <th scope="col" className="py-4 font-medium">Outcome</th>
          </tr></thead>
          <tbody>{rows.map((row) => {
            const s = row.selective; const f = row.full_recompute;
            return <tr key={row.scenario} className="border-t border-rule align-top">
              <th scope="row" className="py-3.5 pr-6 font-normal">{row.title}</th>
              <td className="py-3.5 pr-6"><TaskCells executed={executed(s)} total={5} /></td>
              <td className="py-3.5 pr-6"><TaskCells executed={executed(f)} total={5} /></td>
              <td className="py-3.5 text-stone">{outcomeText(row)}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <ul className="m-0 mt-8 grid list-none gap-4 p-0 md:grid-cols-2">
        {EVALUATION.publication_checks.map((check) => <li key={check.scenario} className="flex gap-4 border-t border-rule pt-4">
          <span className={`mt-1.5 size-3 shrink-0 ${check.passed ? 'bg-forest' : 'bg-ember'}`} aria-hidden="true" />
          <span><strong className="font-medium">{check.title}: {check.passed ? 'passed' : 'failed'}.</strong>{' '}
            <span className="text-stone">{check.detail}</span></span>
        </li>)}
      </ul>
    </div>
  </Section>;
}

const FAQ = [
  ['What is SYNAPSE?', 'The engine underneath FestiOps. It keeps the task graph, versioned facts and decisions, and each task’s context contract, then runs independent tasks in bounded parallel batches. It knows nothing about events: FestiOps registers venue, schedule, gift, budget and fulfilment templates and their checks on top of it.'],
  ['What does GiftChain do?', 'It plans gifts for the event’s volunteer roster. It ranks catalog items within each person’s preferences, exclusions and price limits, picks the lowest-cost compatible mix, and matches people to items with a deterministic min-cost flow. When stock changes it keeps earlier assignments wherever they still hold.'],
  ['Does it run on AWS?', 'Partly, and only when you set it up. With your own AWS account the worker can use Amazon Bedrock for gift proposals and natural-language planning. A DynamoDB Streams and Lambda worker with a SAM template is implemented and tested offline. The hosted stack is not deployed.'],
  ['Is the AI in this demo real?', 'The local demo uses a deterministic planner and says so: every evaluation report is labelled “local deterministic”. Model output, when Bedrock is enabled, is treated as untrusted and must pass the same deterministic checks before anything publishes.'],
  ['How reliable is a repair?', 'Hard limits are checked in code, not by a model: budget, venue capacity, stock, compatible recipients, equipment collisions and pickup deadlines. When a repair fails those checks, or its worker loses the lease, nothing is published and the last valid plan stays visible.'],
  ['Is it accessible?', 'FestiOps targets WCAG 2.2 AA. On this page every control works by keyboard with a visible focus ring, motion stops when your system asks for reduced motion, and every state in the demo is written in words as well as shown in colour.'],
] as const;

export default function Landing() {
  useEffect(() => { document.title = 'FestiOps · Event plans that repair only what broke'; }, []);
  return <>
    <a href="#demo" className="caps sr-only z-50 bg-ivory px-4 py-3 text-coal focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Skip to the demo</a>
    <header className="sticky top-0 z-40 border-b border-rule bg-coal/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1344px] items-center gap-6 px-5 py-3.5 sm:px-8">
        <a href="/" className="caps flex items-center gap-3 text-[15px] font-semibold tracking-[0.3em] text-ivory no-underline"><Mark />FestiOps</a>
        <nav aria-label="Sections" className="ml-auto hidden md:block">
          <ul className="m-0 flex list-none gap-7 p-0">{NAV.map(([href, text]) => <li key={href}>
            <a href={href} className="caps text-[13px] text-stone no-underline hover:text-ivory">{text}</a></li>)}</ul>
        </nav>
        <a href="/demo" className="btn-solid ml-auto px-4 py-2.5 whitespace-nowrap no-underline md:ml-4"><span className="hidden sm:inline">Open live demo</span><span className="sm:hidden">Live demo</span></a>
      </div>
      <nav aria-label="Sections" className="border-t border-rule md:hidden">
        <ul className="m-0 flex list-none gap-6 overflow-x-auto px-5 py-3 pr-16 [scrollbar-width:none] [mask-image:linear-gradient(to_right,#000_80%,transparent)] sm:px-8">{NAV.map(([href, text]) => <li key={href} className="shrink-0">
          <a href={href} className="caps text-[13px] text-stone no-underline">{text}</a></li>)}</ul>
      </nav>
    </header>

    <main>
      <section id="demo" aria-labelledby="hero-title" className="relative">
        <div className="mx-auto grid max-w-[1344px] grid-cols-[minmax(0,1fr)] gap-6 px-5 pt-8 pb-8 sm:gap-8 sm:px-8 sm:pt-12 sm:pb-10 lg:grid-cols-12 lg:pt-14 lg:pb-12">
          <h1 id="hero-title" className="caps m-0 text-[clamp(1.6rem,3.6vw,3.2rem)] leading-[1.04] font-semibold tracking-[0.05em] text-balance lg:col-span-8">
            <span className="block">A supplier runs short.</span><span className="block">Only its dependents rerun.</span><span className="block text-leaf">Nothing else moves.</span>
          </h1>
          <div className="lg:col-span-4 lg:pt-2">
            <p className="m-0 max-w-[42ch] text-base text-ivory sm:text-lg">FestiOps plans campus events and repairs them when something changes late.
              Every decision records the facts it read, so a disruption reruns only the decisions wired to it and keeps the rest as you published them.</p>
            <div className="mt-6 flex flex-wrap gap-3 sm:mt-7">
              <a href="/demo" className="btn-solid no-underline">Open live demo</a>
              <a href="#how" className="btn-line hidden no-underline sm:inline-flex">How it repairs</a>
            </div>
          </div>
        </div>
        <div className="h-1 bg-ember" aria-hidden="true" />
        <div className="mx-auto max-w-[1344px]">
          <h2 className="sr-only">Interactive recovery demo</h2>
          <Circuit />
          <p className="m-0 px-5 py-4 text-sm text-dim sm:px-8">Synthetic campus fixture: 120 attendees, 20 volunteers, INR 50,000 budget.
            Hover a decision to isolate its wires. The live demo runs the same engine against your own events.</p>
        </div>
      </section>

      <Section id="how" title="How it repairs"
        intro={<p className="m-0">One real run, the venue cancellation from the demo above, from report to publication.</p>}>
        <ol className="relative mx-auto grid max-w-[1344px] list-none gap-0 px-5 pb-24 sm:px-8 md:grid-cols-4">
          <span aria-hidden="true" className="absolute top-0 bottom-24 left-[1.6rem] w-[3px] bg-forest sm:left-[2.35rem] md:top-[1.35rem] md:right-8 md:bottom-auto md:left-8 md:h-[3px] md:w-auto" />
          {STEPS.map(([title, body, record], index) => <li key={title} className="relative pb-10 pl-12 md:pb-0 md:pl-0 md:pr-8">
            <span className="absolute top-0 left-0 grid size-11 place-items-center border-2 border-forest bg-coal font-mono text-sm md:static">{index + 1}</span>
            <h3 className="caps-head m-0 text-lg font-medium md:mt-7">{title}</h3>
            <p className="mt-3 mb-4 text-ivory">{body}</p>
            <p className={`m-0 border-t border-rule pt-3 leading-relaxed text-leaf ${index === 0 ? 'font-mono text-[13px]' : 'text-[15px]'}`}>{record}</p>
          </li>)}
        </ol>
      </Section>

      <Section id="inside" title="What is wired in"
        intro={<p className="m-0">Six parts, each one running code in this repository rather than a roadmap item.</p>}>
        <div className="mx-auto max-w-[1344px] px-5 pb-24 sm:px-8">
          <dl className="m-0 border-b border-rule">{PARTS.map(([name, body, where]) => <div key={name}
            className="grid gap-2 border-t border-rule py-6 md:grid-cols-12 md:gap-8">
            <dt className="caps text-[15px] font-medium md:col-span-4">{name}</dt>
            <dd className="m-0 max-w-[60ch] text-ivory md:col-span-6">{body}</dd>
            <dd className="m-0 font-mono text-[13px] text-dim md:col-span-2 md:text-right">{where}</dd>
          </div>)}</dl>
        </div>
      </Section>

      <Results />

      <Section id="pricing" title="Pricing">
        <div className="mx-auto grid max-w-[1344px] border-y border-rule md:grid-cols-2">
          <div className="px-5 py-10 sm:px-8 md:border-r md:border-rule">
            <h3 className="caps-head m-0 text-lg font-medium">Local prototype</h3>
            <p className="mt-2 mb-6 text-3xl font-medium">Free</p>
            <ul className="m-0 grid list-none gap-3 p-0 text-stone">
              {['The dashboard, API, worker and SQLite store, on your machine', 'Every recovery in the demo above, plus your own events',
                'Evaluation Lab with a downloadable JSON report', 'Optional Bedrock planning with your own AWS account and its charges']
                .map((item) => <li key={item} className="flex gap-3"><span className="mt-2.5 size-2 shrink-0 bg-forest" aria-hidden="true" />{item}</li>)}
            </ul>
            <a href="/demo" className="btn-solid mt-8 no-underline">Open live demo</a>
          </div>
          <div className="border-t border-rule px-5 py-10 sm:px-8 md:border-t-0">
            <h3 className="caps-head m-0 text-lg font-medium text-stone">Hosted</h3>
            <p className="mt-2 mb-6 text-3xl font-medium text-stone">Coming soon</p>
            <p className="m-0 max-w-[48ch] text-ivory">A hosted version on AWS is designed and its worker path is tested offline.
              It is not deployed and has no price yet. Sign-in, ownership checks and artifact storage come first.</p>
          </div>
        </div>
      </Section>

      <Section id="faq" title="Questions">
        <div className="mx-auto max-w-[1344px] px-5 pb-24 sm:px-8 lg:grid lg:grid-cols-12 lg:gap-8">
          <div className="border-b border-rule lg:col-span-8 lg:col-start-5">{FAQ.map(([question, answer]) => <details key={question}
            className="group border-t border-rule">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-6 py-4 text-lg [&::-webkit-details-marker]:hidden">
              {question}
              <svg viewBox="0 0 16 16" className="size-4 shrink-0 stroke-ivory transition-transform duration-300 group-open:rotate-45" aria-hidden="true">
                <path d="M8 1v14M1 8h14" strokeWidth="2" /></svg>
            </summary>
            <p className="mt-0 mb-6 max-w-[62ch] text-ivory">{answer}</p>
          </details>)}</div>
        </div>
      </Section>
    </main>

    <footer className="border-t border-rule">
      <div className="mx-auto grid max-w-[1344px] grid-cols-[minmax(0,1fr)] gap-10 px-5 py-16 sm:px-8 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <p className="caps m-0 text-[clamp(1.5rem,3vw,2.2rem)] leading-tight font-medium">Break a plan and watch it repair.</p>
          <a href="/demo" className="btn-solid mt-7 no-underline">Open live demo</a>
        </div>
        <div className="lg:col-span-5 lg:col-start-8">
          <p className="mt-0 text-ivory">The live demo needs the local API and worker. From the project folder:</p>
          <pre className="m-0 overflow-x-auto border border-rule p-4 font-mono text-[13px] leading-relaxed text-ivory">{`python -m uvicorn festiops.api:create_app --factory
python -m festiops.worker`}</pre>
          <p className="mt-6 mb-0 text-sm text-dim">FestiOps with GiftChain, powered by SYNAPSE. All people, prices and suppliers shown are synthetic.</p>
        </div>
      </div>
    </footer>
  </>;
}
