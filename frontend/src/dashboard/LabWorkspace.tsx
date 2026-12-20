import { useState } from 'react';
import { label, request } from '../api';
import { outcomeText } from '../evaluation';
import type { EvaluationReport } from '../evaluation';
import { Empty, Field, Rule } from './ui';

type Report = EvaluationReport;
type Row = Report['results'][number];
// Both published and refused outcomes fit this shape, so fields are read without narrowing the JSON-inferred union.
type Outcome = {
  published: boolean; elapsed_ms: number; executed?: number; preserved?: number; revalidated?: number;
  executed_tasks?: string[]; preserved_tasks?: string[]; revalidated_tasks?: string[];
  failure_reason?: string; prior_plan_preserved?: boolean;
};

const count = (outcome: Outcome) => outcome.published && typeof outcome.executed === 'number' ? outcome.executed : null;
const figure = (value: number | undefined) => typeof value === 'number' ? value : '—';
const cell = 'py-3 pr-6 align-top';
const head = 'py-3 pr-6 font-medium';

function download(report: Report) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'festiops-local-evaluation.json';
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function reduction(row: Row) {
  const selective = count(row.selective); const full = count(row.full_recompute);
  return selective !== null && full ? `${Math.round((1 - selective / full) * 100)}%` : '—';
}

const ROW = 58; const TOP = 30; const SPAN = 60; // SPAN: percent of the width the longest bar takes, leaving room for its label.

function Bar({ y, value, max, fill, name, note }: { y: number; value: number | null; max: number; fill: string; name: string; note?: string }) {
  if (value === null) return <g>
    <rect x="0.5" y={y + 0.5} width="24" height="9" fill="none" stroke="var(--color-wire)" strokeDasharray="4 3" />
    <text x="24" dx="8" y={y + 9} className="fill-stone text-[12px]">refused</text>
  </g>;
  const width = `${(value / max) * SPAN}%`;
  return <g>
    <rect x="0" y={y} width={width} height="10" fill={fill} />
    <text x={width} dx="8" y={y + 9} className="fill-stone text-[12px]"><tspan className="fill-ivory font-mono">{value}</tspan> {name}{note && <> · <tspan className="fill-ivory font-mono">{note}</tspan> fewer</>}</text>
  </g>;
}

/** Paired horizontal bars per scenario. Geometry is in percent so text keeps its size at any width. */
function Chart({ rows }: { rows: Row[] }) {
  const max = Math.max(1, ...rows.flatMap((row) => [count(row.selective) ?? 0, count(row.full_recompute) ?? 0]));
  return <figure className="m-0">
    <svg role="img" aria-label="Tasks executed per scenario, selective versus full rerun" width="100%" height={TOP + rows.length * ROW}
      className="block text-[13px]">
      <g aria-hidden="true">
        <rect x="0" y="4" width="10" height="10" fill="var(--color-forest)" />
        <text x="16" y="13" className="fill-stone text-[12px]">Selective</text>
        <rect x="90" y="4" width="10" height="10" fill="var(--color-wire)" />
        <text x="106" y="13" className="fill-stone text-[12px]">Full rerun</text>
      </g>
      {rows.map((row, index) => {
        const y = TOP + index * ROW;
        return <g key={row.scenario}>
          <title>{`${row.title}: selective ${count(row.selective) ?? 'refused'}, full rerun ${count(row.full_recompute) ?? 'refused'}`}</title>
          <text x="0" y={y + 13} className="fill-ivory">{row.title}</text>
          <Bar y={y + 21} value={count(row.selective)} max={max} fill="var(--color-forest)" name="selective" />
          <Bar y={y + 36} value={count(row.full_recompute)} max={max} fill="var(--color-wire)" name="full"
            note={reduction(row) === '—' ? undefined : reduction(row)} />
        </g>;
      })}
    </svg>
    {/* A wrapper, because a table ignores the 1px width of `sr-only` and would widen the page. */}
    <div className="sr-only"><table>
      <caption>Chart data: tasks executed per scenario</caption>
      <thead><tr><th scope="col">Scenario</th><th scope="col">Selective</th><th scope="col">Full rerun</th><th scope="col">Fewer tasks</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.scenario}>
        <th scope="row">{row.title}</th>
        <td>{count(row.selective) ?? 'refused'}</td>
        <td>{count(row.full_recompute) ?? 'refused'}</td>
        <td>{reduction(row)}</td>
      </tr>)}</tbody>
    </table></div>
  </figure>;
}

function Tasks({ title, tasks }: { title: string; tasks?: string[] }) {
  return <>
    <dt className="caps text-[13px] font-semibold text-stone">{title}</dt>
    <dd className="m-0 mb-3">{tasks?.map(label).join(', ') || 'None'}</dd>
  </>;
}

function OutcomeDetails({ title, outcome }: { title: string; outcome: Outcome }) {
  return <section aria-label={title} className="border-t border-rule pt-4">
    <h3 className="caps-head m-0 text-base font-medium">{title}</h3>
    <p className="mt-2 text-stone">{outcome.published ? 'Published' : 'Rejected'} · <span className="font-mono">{outcome.elapsed_ms.toFixed(3)} ms</span></p>
    {outcome.published ? <dl className="m-0">
      <Tasks title={`Executed · ${outcome.executed}`} tasks={outcome.executed_tasks} />
      <Tasks title={`Preserved · ${outcome.preserved}`} tasks={outcome.preserved_tasks} />
      <Tasks title={`Revalidated within preserved · ${outcome.revalidated}`} tasks={outcome.revalidated_tasks} />
    </dl> : <>
      <p className="m-0">{outcome.failure_reason ?? 'No reason was recorded.'}</p>
      {outcome.prior_plan_preserved && <p className="mt-2 mb-0">Prior published plan preserved.</p>}
      <p className="mt-2 mb-0 text-sm text-dim">Task counts are unavailable for a rejected run.</p>
    </>}
  </section>;
}

export function LabWorkspace() {
  const [report, setReport] = useState<Report>();
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const scenario = report?.results.find((row) => row.scenario === selected) ?? report?.results[0];

  async function runEvaluation() {
    setBusy(true);
    setError('');
    try {
      setReport(await request<Report>('/evaluation'));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not run local evaluation.');
    } finally { setBusy(false); }
  }

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-12">
    <section aria-label="Evaluation results" aria-busy={busy} className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-[60ch]">
          <h2 className="caps-head m-0 text-lg font-medium">Selective repair versus full rerun</h2>
          <p className="mt-2 mb-0 text-stone">Both methods use the same updated demo inputs and deterministic checks.
            The full rerun starts with no prior decisions. Timings measure one local engine run per method,
            excluding setup. The evaluation uses no AWS and does not change saved events.</p>
        </div>
        <button type="button" className="btn-solid" disabled={busy} onClick={() => void runEvaluation()}>Run local evaluation</button>
      </div>
      {/* Always mounted so screen readers announce the change; absolute when empty, so it takes no grid row. */}
      <p role="status" className="m-0 text-stone empty:sr-only">{busy ? 'Running demo scenarios…' : ''}</p>
      {error && <p role="alert" className="m-0 border-l-2 border-ember pl-3 text-ivory">{error}</p>}
      {!report && !busy && !error && <Empty>No evaluation has run yet.</Empty>}
      {report && <>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="m-0"><strong className="font-mono font-medium">{report.results.filter((row) => row.equivalent).length} of {report.results.length}</strong> scenarios agreed.</p>
          <button type="button" className="btn-line" onClick={() => download(report)}>Download evaluation report</button>
        </div>
        <Chart rows={report.results} />
        <div className="overflow-x-auto border-y border-rule">
          <table className="w-full min-w-[52rem] border-collapse text-left text-[15px]">
            <caption className="sr-only">Scenario results</caption>
            <thead><tr className="caps text-[13px] text-dim">
              {['Scenario', 'Selective', 'Full rerun', 'Preserved', 'Revalidated', 'Recall'].map((title) =>
                <th key={title} scope="col" className={head}>{title}</th>)}
              <th scope="col" className="py-3 font-medium">Outcome</th>
            </tr></thead>
            <tbody>{report.results.map((row) => {
              const selective: Outcome = row.selective; const full: Outcome = row.full_recompute;
              return <tr key={row.scenario} className="border-t border-rule">
                <th scope="row" className={`${cell} font-normal`}>{row.title}</th>
                <td className={`${cell} font-mono`}>{count(selective) ?? 'refused'}</td>
                <td className={`${cell} font-mono`}>{count(full) ?? 'refused'}</td>
                <td className={`${cell} font-mono`}>{figure(selective.preserved)}</td>
                <td className={`${cell} font-mono`}>{figure(selective.revalidated)}</td>
                <td className={`${cell} font-mono`}>{row.impact ? `${Math.round(row.impact.recall * 100)}%` : 'n/a'}</td>
                <td className="py-3 align-top text-stone">{outcomeText(row)}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      </>}
    </section>

    {report && <Rule title="Publication checks">
      <div className="overflow-x-auto"><table className="w-full border-collapse text-left text-[15px]">
        <thead><tr className="caps text-[13px] text-dim">
          <th scope="col" className={head}>Check</th><th scope="col" className={head}>Result</th><th scope="col" className="py-3 font-medium">Detail</th>
        </tr></thead>
        <tbody>{report.publication_checks.map((check) => <tr key={check.scenario} className="border-t border-rule">
          <th scope="row" className={`${cell} font-normal`}>{check.title}</th>
          <td className={`${cell} ${check.passed ? 'text-leaf' : 'text-ivory'}`}>{check.passed ? 'passed' : 'failed'}</td>
          <td className="py-3 align-top text-stone">{check.detail}</td>
        </tr>)}</tbody>
      </table></div>
    </Rule>}

    {report && scenario && <Rule title="Scenario details">
      <div className="max-w-sm">
        <Field label="Scenario">
          <select className="field" value={scenario.scenario} onChange={(event) => setSelected(event.target.value)}>
            {report.results.map((row) => <option key={row.scenario} value={row.scenario}>{row.title}</option>)}
          </select>
        </Field>
      </div>
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <OutcomeDetails title="Selective repair" outcome={scenario.selective} />
        <OutcomeDetails title="Full rerun" outcome={scenario.full_recompute} />
      </div>
      {scenario.impact && <p className="mt-6 mb-0 max-w-[70ch] text-stone">
        Affected-task recall <span className="font-mono">{Math.round(scenario.impact.recall * 100)}%</span> · Unnecessary executions{' '}
        {scenario.impact.unnecessary_executions.map(label).join(', ') || 'none'}.
        Expected to revisit {scenario.impact.expected_tasks.map(label).join(', ')}.
      </p>}
    </Rule>}

    {report && <Rule title="Local evidence checks">
      <ul className="grid gap-2">
        {report.evidence_checks.map((check) => <li key={check.scenario}>
          <strong>{check.title} · {check.passed ? 'passed' : 'failed'}</strong><p>{check.detail}</p>
        </li>)}
      </ul>
      <h3>Graph-filtered vs vector-only retrieval</h3>
      <p>{report.retrieval_check.provider}: vector-only ranked {report.retrieval_check.vector_only_candidates} candidates;
        graph filtering ranked {report.retrieval_check.graph_candidates}. Top matches:
        {' '}{report.retrieval_check.vector_only_top} and {report.retrieval_check.graph_top} respectively.</p>
    </Rule>}
    {report && <Rule title="Master-plan scenario coverage">
      <p>{report.master_plan_coverage.filter((item) => item.passed).length} of {report.master_plan_coverage.length} master-plan scenarios passed.</p>
      <ul className="grid gap-2">
        {report.controlled_checks.map((check) => <li key={check.scenario}>
          {check.title} · {check.passed ? 'passed' : 'failed'}
        </li>)}
      </ul>
    </Rule>}
    <Rule title="Pending">
      <ul className="m-0 grid list-none gap-2 p-0 text-stone">
        <li>End-to-end live vector-only baseline: not run</li>
        <li>Token accounting: not measured</li>
      </ul>
    </Rule>
  </div>;
}
