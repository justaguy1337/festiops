import report from './evaluation.json';

export type Decision = 'venue' | 'schedule' | 'allocation' | 'fulfilment' | 'budget';
export const DECISIONS: Decision[] = ['venue', 'schedule', 'allocation', 'fulfilment', 'budget'];

type Outcome = (typeof report.results)[number]['selective'];
const result = (id: string) => {
  const found = report.results.find((item) => item.scenario === id);
  if (!found) throw new Error(`Evaluation report has no ${id} scenario`);
  return found;
};
const failure = (id: string) => {
  const outcome: Outcome = result(id).selective;
  if (!('failure_reason' in outcome) || typeof outcome.failure_reason !== 'string') throw new Error(`${id} did not reject`);
  return outcome.failure_reason;
};
const tasks = (id: string) => {
  const outcome = result(id).selective;
  if (!('executed_tasks' in outcome)) throw new Error(`${id} did not publish`);
  return { rerun: outcome.executed_tasks as Decision[], kept: outcome.preserved_tasks as Decision[] };
};

export type Scenario = {
  id: 'stock' | 'venue' | 'conflict';
  label: string;
  fact: { name: string; from: string; to: string; source: string };
  rerun: Decision[];
  kept: Decision[];
  outcome: string;
  next: { label: string; reason: string };
};

// Figures come from python -m festiops.demo and the fixture runs in evaluation.json; nothing here is estimated.
export const SCENARIOS: Scenario[] = [
  {
    id: 'stock', label: 'Gift stock shortage',
    fact: { name: 'catalog/mug', from: 'v1 · 20 in stock', to: 'v2 · 15 in stock', source: 'vendor confirmation' },
    ...tasks('stock_shortfall'),
    outcome: 'GiftChain keeps 15 mugs at INR 250 and adds 5 notebooks at INR 300 for 20 volunteers. Event total INR 45,250 of the INR 50,000 budget.',
    next: { label: 'Stock can no longer cover every volunteer', reason: failure('insufficient_inventory') },
  },
  {
    id: 'venue', label: 'Venue cancellation',
    fact: { name: 'venue_available', from: 'v1 · true', to: 'v2 · false', source: 'organiser report' },
    ...tasks('venue_cancellation'),
    outcome: 'The 130-seat Community hall replaces the College auditorium for 120 attendees. Gifts and pickup lists are untouched. Event total INR 46,500.',
    next: { label: 'Community hall cancels too', reason: failure('no_venue_fits') },
  },
  {
    id: 'conflict', label: 'Resource conflict',
    fact: { name: 'projector-a', from: 'available', to: 'unavailable', source: 'organiser availability report' },
    ...tasks('projector_unavailable'),
    outcome: 'Check-in display (17:45–18:15) moves to Projector C. Stage presentation keeps Projector B (18:00–18:45). Venue and gifts are untouched.',
    next: { label: 'Projector C goes down as well', reason: failure('overlapping_equipment_conflict') },
  },
];

export const EVALUATION = report;
