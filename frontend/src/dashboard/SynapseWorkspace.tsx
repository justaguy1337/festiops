import { useEffect, useState } from 'react';
import { label, money, post, request } from '../api';
import type {
  Booking, Budget, Comparison, Contract, Decision, History, Item, Logistics, Registry, Run, Schedule, Venue,
} from '../api';
import { ContractVersions } from './ContractDetails';
import { Empty, Field, Rule } from './ui';
import type { WorkspaceProps } from './useEventData';

const tableCell = 'border-b border-rule px-3 py-2.5 text-left align-top';
const tableHead = `${tableCell} caps text-[13px] font-semibold text-stone`;
const subhead = 'caps m-0 text-[13px] font-semibold text-stone';
const summary = 'min-h-6 cursor-pointer py-1.5 text-ivory';
const TITLES: Record<string, string> = { allocation: 'Gift allocation' };
const title = (task: string) => TITLES[task] ?? label(task);

function execution(run: Run, task: string): string {
  const trace = run.trace;
  if (trace?.executed.includes(task)) return 'Executed';
  if (trace?.resumed?.includes(task)) return 'Resumed';
  if (trace?.revalidated.includes(task)) return 'Revalidated';
  if (trace?.reused.includes(task)) return 'Reused';
  return 'Execution unavailable';
}

function booking(item: Booking) {
  return `${item.activity}: ${item.name}, ${item.start}–${item.end}, ${money(item.cost_inr)}`;
}

function logistics(info: Logistics): string[] {
  return [booking(info.vendor), `Catering capacity: ${info.vendor.capacity}`, ...info.equipment.map(booking)];
}

function describe(task: string, value: unknown): string[] {
  if (value === undefined) return ['Decision absent'];
  switch (task) {
    case 'venue': {
      if (typeof value === 'string') return [value];
      const venue = value as Venue;
      return [venue.name, `${venue.capacity} seats`, money(venue.cost_inr)];
    }
    case 'schedule': {
      const schedule = value as Schedule & { venue: string; start: string };
      return [`${schedule.venue} · Starts ${schedule.start}`,
        ...(schedule.duties ?? []).map((duty) => `${duty.duty}: ${duty.volunteer_id ?? 'Organiser'}`),
        ...(schedule.logistics ? logistics(schedule.logistics) : [])];
    }
    case 'allocation':
      return (value as Item[]).map((item) => `${label(item.sku)} × ${item.quantity} at ${money(item.unit_price)}`);
    case 'fulfilment': {
      const fulfilment = value as { pickup: string; assignments?: { recipient_id: string; sku: string }[] };
      return [`Pickup: ${fulfilment.pickup}`, ...(fulfilment.assignments ?? [])
        .map((item) => `${item.recipient_id}: ${label(item.sku)}`)];
    }
    case 'budget': {
      const budget = value as Budget;
      return [`Event total: ${money(budget.total_inr)}`, `Gifts: ${money(budget.gift_cost_inr)}`,
        `Remaining: ${money(budget.remaining_inr)}`];
    }
    case 'guest_brief': {
      const brief = value as { schedule: unknown; pickup: string; status: string };
      return [label(brief.status), ...describe('schedule', brief.schedule), `Pickup: ${brief.pickup}`];
    }
    default: return [String(value)];
  }
}

function Output({ task, value }: { task: string; value: unknown }) {
  const lines = describe(task, value);
  return <ul className="m-0 list-none p-0">{lines.length ? lines.map((line, index) => <li key={index}>{line}</li>) : <li>None</li>}</ul>;
}

type Evidence = {
  contract: Contract | null;
  decision: Decision | null;
  facts: { id: string; version: number; fact: { source: string; value: unknown; observed_at: string } | null }[];
};

function HistoricalEvidence({ path, run, task }: { path: string; run: string; task: string }) {
  const [result, setResult] = useState<Evidence>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    request<Evidence>(`${path}/runs/${run}/evidence/${encodeURIComponent(task)}`, { signal: controller.signal })
      .then(setResult).catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [path, run, task]);
  if (error) return <p role="alert" className="m-0 border-l-2 border-ember pl-3 text-ivory">{error}</p>;
  if (!result) return <p className="m-0 text-stone">Loading historical evidence…</p>;
  if (!result.contract) return <p className="m-0 text-stone">Historical contract unavailable.</p>;
  return <>
    <ContractVersions contract={result.contract} decision={result.decision} />
    <h4 className={`${subhead} mt-4`}>Recorded evidence</h4>
    {result.facts.length ? result.facts.map(({ id, version, fact }) => <details key={id} className="border-b border-rule">
      <summary className={`${summary} [overflow-wrap:anywhere]`}>{id} · v{version}{fact ? ` · ${fact.source}` : ' · Evidence unavailable'}</summary>
      {fact && <>
        <p className="m-0 text-sm text-stone">Observed {new Date(fact.observed_at).toLocaleString()}</p>
        <pre className="m-0 my-2 overflow-x-auto font-mono text-[13px] text-stone">{JSON.stringify(fact.value, null, 2)}</pre>
      </>}
    </details>) : <p className="m-0 text-stone">No fact references recorded for this decision.</p>}
  </>;
}

/** Published-run history, historical evidence and run comparison. Reads the history the shell already polls. */
function RunHistory({ eventId, history }: { eventId: string; history: History }) {
  const [comparison, setComparison] = useState<Comparison>();
  const [selection, setSelection] = useState<[string, string]>();
  const [evidenceRun, setEvidenceRun] = useState('');
  const [evidenceTask, setEvidenceTask] = useState('');
  const [compareError, setCompareError] = useState('');
  const path = `/events/${eventId}`;
  const successful = history.runs.filter((run) => run.status === 'succeeded');
  const inspected = successful.find((run) => run.id === evidenceRun);
  const inspectedTask = inspected?.trace?.contracts.find(({ task_id }) => task_id === evidenceTask)?.task_id
    ?? inspected?.trace?.contracts[0]?.task_id;
  const [before, after] = selection ?? [successful[1]?.id, successful[0]?.id];

  useEffect(() => {
    if (!before || !after || before === after) return;
    const controller = new AbortController();
    setCompareError('');
    const params = new URLSearchParams({ before, after });
    request<Comparison>(`${path}/run-comparison?${params}`, { signal: controller.signal })
      .then(setComparison).catch((error: Error) => {
        if (!controller.signal.aborted) setCompareError(error.message);
      });
    return () => controller.abort();
  }, [path, before, after]);

  const current = comparison?.before.run.id === before && comparison?.after.run.id === after ? comparison : undefined;
  const published = successful.find((run) => run.project_revision === history.published_revision)?.id;
  return <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
    <section aria-label="Event runs" className="min-w-0">
      <h3 className={subhead}>Runs</h3>
      <p className="m-0 mt-2 text-sm text-dim">Batch grouping is shown for the latest run only.</p>
      {!history.runs.length && <p className="text-stone">No runs yet.</p>}
      <ul className="m-0 mt-3 list-none p-0">{history.runs.map((run) => <li key={run.id} className="border-b border-rule py-3">
        <strong className="font-semibold">Revision {run.project_revision} · {label(run.status)}</strong>
        <p className="m-0 text-stone">{[run.trigger, run.source].filter(Boolean).join(' · ') || 'Trigger and source unavailable'}</p>
        {run.id === published && <p className="m-0 text-leaf">Currently published</p>}
        {run.error && <p className="m-0 text-stone">{run.error}</p>}
        {run.status !== 'succeeded' && !!run.dispatched_tasks?.length &&
          <small className="block text-dim">Last dispatched · {run.dispatched_tasks.map(label).join(', ')}</small>}
        {run.trace && <small className="block text-dim">Executed: {run.trace.executed.map(label).join(', ') || 'None'} · Revalidated: {' '}
          {run.trace.revalidated.map(label).join(', ') || 'None'} · Reused: {' '}
          {run.trace.reused.filter((task) => !run.trace!.revalidated.includes(task)).map(label).join(', ') || 'None'}</small>}
      </li>)}</ul>
    </section>
    {!!successful.length && <section aria-label="Historical contracts" className="grid min-w-0 content-start gap-4">
      <h3 className={subhead}>Historical contracts</h3>
      <Field label="Evidence revision">
        <select className="field" value={evidenceRun} onChange={(event) => {
          setEvidenceRun(event.target.value); setEvidenceTask('');
        }}>
          <option value="">Choose a published revision</option>
          {successful.map((run) => <option key={run.id} value={run.id}>Revision {run.project_revision}</option>)}
        </select>
      </Field>
      {inspected && (inspectedTask ? <>
        <Field label="Decision to inspect">
          <select className="field" value={inspectedTask} onChange={(event) => setEvidenceTask(event.target.value)}>
            {inspected.trace?.contracts.map(({ task_id }) => <option key={task_id} value={task_id}>{label(task_id)}</option>)}
          </select>
        </Field>
        <div><HistoricalEvidence key={`${inspected.id}/${inspectedTask}`} path={path} run={inspected.id} task={inspectedTask} /></div>
      </> : <p className="m-0 text-stone">Historical contract unavailable for this revision.</p>)}
    </section>}
    <section aria-label="Run comparison" className="grid min-w-0 content-start gap-4 lg:col-span-2">
      <h3 className={subhead}>Compare published runs</h3>
      {successful.length < 2 ? <p className="m-0 text-stone">Publish two plans to compare their decisions.</p> : <>
        <div className="grid gap-4 sm:grid-cols-2">
          {(['Before', 'After'] as const).map((side) => <Field key={side} label={`${side} revision`}>
            <select className="field" value={side === 'Before' ? before : after} onChange={(event) => setSelection(side === 'Before'
              ? [event.target.value, after!] : [before!, event.target.value])}>
              {successful.map((run) => <option key={run.id} value={run.id}>
                Revision {run.project_revision}{run.snapshot_available ? '' : ' (snapshot unavailable)'}
              </option>)}
            </select>
          </Field>)}
        </div>
        {before === after ? <p className="m-0 text-stone">Choose two different runs.</p>
          : compareError ? <p role="alert" className="m-0 border-l-2 border-ember pl-3 text-ivory">{compareError}</p>
          : !current ? <p className="m-0 text-stone">Loading comparison…</p>
          : !current.before.outputs || !current.after.outputs || !current.changed
            ? <p className="m-0 text-stone">Exact comparison unavailable. One or both runs were published without an output snapshot.</p>
            : <div className="overflow-x-auto"><table className="w-full border-collapse text-[15px]">
              <thead><tr><th className={tableHead}>Decision</th><th className={tableHead}>Change</th><th className={tableHead}>After run</th>
                <th className={tableHead}>Before</th><th className={tableHead}>After</th></tr></thead>
              <tbody>{[...new Set([...Object.keys(current.before.outputs), ...Object.keys(current.after.outputs)])].map((task) =>
                <tr key={task}><th scope="row" className={`${tableCell} font-normal`}>{label(task)}</th>
                  <td className={tableCell}>{current.changed!.includes(task) ? 'Changed' : 'Unchanged'}</td>
                  <td className={tableCell}>{execution(current.after.run, task)}</td>
                  <td className={tableCell}><Output task={task} value={current.before.outputs![task]} /></td>
                  <td className={tableCell}><Output task={task} value={current.after.outputs![task]} /></td></tr>)}
              </tbody>
            </table></div>}
      </>}
    </section>
  </div>;
}

/** Jobs, the latest run's trace and batches, context packages, the agent registry and run history. */
export function SynapseWorkspace({ eventId, data, mutate, busy, error }: WorkspaceProps) {
  const { run, plan, graph, history } = data;
  const [registry, setRegistry] = useState<Registry>();
  const [registryError, setRegistryError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    request<Registry>('/registry', { signal: controller.signal }).then(setRegistry)
      .catch((failure: Error) => { if (!controller.signal.aborted) setRegistryError(failure.message); });
    return () => controller.abort();
  }, []);

  const act = (id: string, action: string) => () => void mutate(() => post(`/runs/${id}/${action}`));
  const jobs = history.runs.filter((item) => item.status === 'pending' || item.status === 'running');
  const trace = run?.trace;
  const tone = run?.status === 'succeeded' ? 'text-leaf' : run?.status === 'failed' ? 'text-flame' : 'text-ivory';

  return <div className="grid max-w-[64rem] grid-cols-1 gap-10">
    {error && <p role="alert" className="m-0 border-l-2 border-ember pl-3 text-ivory">{error}</p>}

    <Rule title="Jobs">
      {jobs.length ? <ul className="m-0 list-none p-0">{jobs.map((job) => <li key={job.id}
        className="flex flex-wrap items-center justify-between gap-3 border-b border-rule py-3">
        <span>Revision {job.project_revision} · {label(job.status)}{job.trigger && <span className="text-stone"> · {job.trigger}</span>}</span>
        <button type="button" className="btn-line" disabled={busy} onClick={act(job.id, 'cancel')}>Cancel run</button>
      </li>)}</ul> : <Empty>No job running</Empty>}
    </Rule>

    <Rule title="Latest run">
      {!run ? <Empty>No run has been queued.</Empty> : <div className="grid gap-4">
        <div>
          <p className={`caps m-0 text-[13px] font-semibold ${tone}`}>{label(run.status)}</p>
          <p className="m-0 mt-1 text-stone">Revision {run.project_revision} · {run.attempts} {run.attempts === 1 ? 'attempt' : 'attempts'}</p>
        </div>
        {run.error && <p role="status" className="m-0 text-ivory">{run.error}</p>}
        {run.status !== 'succeeded' && !!run.dispatched_tasks?.length && <p className="m-0 text-stone">
          Last dispatched · {run.dispatched_tasks.map(label).join(', ')}
        </p>}
        {run.timed_out_task && <p className="m-0">Timed-out task · {label(run.timed_out_task)}</p>}
        {trace && <div className="grid gap-6 sm:grid-cols-2">
          <div><h3 className={subhead}>Executed <span className="font-mono">{trace.executed.length}</span></h3>
            <ul className="m-0 mt-2 list-none p-0">{trace.executed.map((id) => <li key={id} className="border-b border-rule py-1.5">{label(id)}</li>)}</ul></div>
          <div><h3 className={subhead}>Reused <span className="font-mono">{trace.reused.length}</span></h3>
            <ul className="m-0 mt-2 list-none p-0">{trace.reused.map((id) => <li key={id} className="border-b border-rule py-1.5">
              {label(id)}{trace.revalidated.includes(id) && ' · Revalidated'}
            </li>)}</ul></div>
        </div>}
        {!!trace?.resumed?.length && <p className="m-0">Resumed from checkpoint · {trace.resumed.map(label).join(', ')}</p>}
        {run.approved_at !== null && <p className="m-0 text-leaf">Approved for this revision</p>}
        {run.status === 'succeeded' && plan.current && run.approved_at === null &&
          <div><button type="button" className="btn-solid" disabled={busy} onClick={act(run.id, 'approve')}>Approve revision</button></div>}
        {(run.status === 'failed' || run.status === 'cancelled') &&
          <div><button type="button" className="btn-solid" disabled={busy} onClick={act(run.id, 'retry')}>Retry run</button></div>}
      </div>}
    </Rule>

    <Rule title="Batch timeline" intro="Tasks in one batch have no dependency on each other.">
      {!run ? <Empty>No run has been queued.</Empty>
        : <ol aria-label="Batches" className="m-0 list-none p-0">{graph.batches.map((batch, index) =>
          <li key={index} className="grid gap-1 border-b border-rule py-3 sm:grid-cols-[8rem_1fr]">
            <span className={subhead}>Batch <span className="font-mono">{index + 1}</span></span>
            <ul className="m-0 list-none p-0">{batch.map((task) => <li key={task}>
              {title(task)} — {trace ? execution(run, task).toLowerCase() : 'waiting'}
              {run.dispatched_tasks.includes(task) && <span className="text-stone"> · dispatched</span>}
            </li>)}</ul>
          </li>)}</ol>}
    </Rule>

    {/* The run's own contracts: an unpublished run must not show the published versions. */}
    <Rule title="Context packages" intro="The fact and decision versions each task was given.">
      {trace?.contracts.length ? trace.contracts.map((contract) => <details key={contract.task_id} className="border-b border-rule">
        <summary className={summary}>{title(contract.task_id)}</summary>
        <div className="pb-4"><ContractVersions contract={contract}
          decision={run!.status === 'succeeded' ? plan.decisions[contract.task_id] ?? null : null} /></div>
      </details>) : <Empty>No context packages recorded yet.</Empty>}
    </Rule>

    <Rule title="Agent registry">
      {registryError ? <p role="alert" className="m-0 border-l-2 border-ember pl-3 text-ivory">{registryError}</p>
        : !registry ? <p className="m-0 text-stone">Loading agent registry…</p>
        : <div className="overflow-x-auto"><table aria-label="Agent registry" className="w-full border-collapse text-[15px]">
          <thead><tr><th className={tableHead}>Agent</th><th className={tableHead}>Capabilities</th>
            <th className={tableHead}>Priority</th><th className={tableHead}>Tasks</th></tr></thead>
          <tbody>{registry.agents.map((agent) => <tr key={agent.id}>
            <th scope="row" className={`${tableCell} font-mono text-[13px] font-normal`}>{agent.id}</th>
            <td className={`${tableCell} font-mono text-[13px]`}>{agent.capabilities.join(', ')}</td>
            <td className={`${tableCell} font-mono text-[13px]`}>{agent.priority}</td>
            <td className={tableCell}>{agent.tasks.map(title).join(', ') || 'None'}</td>
          </tr>)}</tbody>
        </table></div>}
    </Rule>

    <Rule title="Model usage">
      <p className="m-0 text-stone">Not measured: local deterministic provider</p>
    </Rule>

    <Rule title="Run history">
      <RunHistory eventId={eventId} history={history} />
    </Rule>
  </div>;
}
