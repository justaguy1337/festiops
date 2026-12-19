import { EVALUATION } from './landing/scenarios';

export type EvaluationRow = (typeof EVALUATION.results)[number];

const reason = (outcome: EvaluationRow['selective'] | EvaluationRow['full_recompute']) =>
  'failure_reason' in outcome ? outcome.failure_reason : undefined;

export function outcomeText(row: EvaluationRow): string {
  const s = row.selective; const f = row.full_recompute;
  if (!row.equivalent || s.published !== f.published) return 'Outcomes differ between the two strategies';
  if (!s.published) {
    const selective = reason(s) ?? reason(f) ?? 'No reason was recorded.';
    const full = reason(f);
    return `Both refused. ${selective}${full && full !== selective ? ` Full rerun: ${full}` : ''}`;
  }
  return s.executed === 0
    ? `Same plan, nothing rerun${s.revalidated ? `, ${s.revalidated} contract revalidated` : ''}`
    : 'Same plan as the full rerun';
}

export type EvaluationReport = typeof EVALUATION;
