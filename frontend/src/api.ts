import { workspaceToken } from './session';

export type Event = {
  id: string;
  name: string;
  attendees: number;
  revision: number;
  published_revision: number | null;
  active_run: string | null;
  event_date: string | null;
};

export type Contract = {
  task_id: string;
  agent_id: string;
  fact_versions: [string, number][];
  decision_versions: [string, number][];
};

export type Decision<T = unknown> = {
  version: number;
  contract_revision: number;
  contract: Contract;
  result: T;
};

export type Plan = {
  event: Event;
  current: boolean;
  stale: string[];
  volunteer_ids: string[];
  planning_inputs: { start: string; budget_inr: number };
  decisions: Record<string, Decision>;
};

export type Budget = { total_inr: number; gift_cost_inr: number; remaining_inr: number };
export type Venue = { id: string; name: string; capacity: number; cost_inr: number };
export type Booking = { id: string; name: string; activity: string; start: string; end: string; cost_inr: number };
export type Logistics = { vendor: Booking & { capacity: number }; equipment: Booking[]; cost_inr: number };
export type Schedule = { duties?: { duty: string; volunteer_id: string | null }[]; logistics?: Logistics };
export type Item = { sku: string; quantity: number; unit_price: number };
export type CatalogFact = {
  id: string;
  entity: string;
  version: number;
  source: string;
  value: { sku: string; description: string; in_stock: number; unit_price: number };
};
export type Recipient = { id: string; preferred_skus: string[]; excluded_skus: string[]; max_unit_price_inr: number | null };
export type GiftPlan = {
  recipients: Recipient[];
  pickup: string | null;
  catalog: CatalogFact[];
  current: boolean;
  allocation: Decision<Item[]> | null;
  fulfilment: Decision<{ pickup: string; assignments: { recipient_id: string; sku: string }[] }> | null;
};

export type Graph = {
  tasks: { id: string; capability: string; depends_on: string[] }[];
  relations: { source: string; target: string; kind: string }[];
  batches: string[][];
};

export type Registry = {
  agents: { id: string; capabilities: string[]; priority: number; tasks: string[] }[];
  tasks: { id: string; capability: string; depends_on: string[]; allowed_agents: string[] | null }[];
};

export type Run = {
  id: string;
  status: 'pending' | 'running' | 'succeeded' | 'superseded' | 'failed' | 'cancelled';
  project_revision: number;
  attempts: number;
  error: string | null;
  dispatched_tasks: string[];
  timed_out_task: string | null;
  approved_at: number | null;
  trace: { executed: string[]; reused: string[]; revalidated: string[]; resumed?: string[]; contracts: Contract[] } | null;
};

export type HistoryRun = Run & { trigger: string | null; source: string | null; snapshot_available: boolean };
export type History = { published_revision: number | null; runs: HistoryRun[] };
export type Snapshot = { run: HistoryRun; outputs: Record<string, unknown> | null };
export type Comparison = { before: Snapshot; after: Snapshot; changed: string[] | null };

export class RequestError extends Error {
  constructor(message: string, public readonly status: number, public readonly path: string) {
    super(message);
  }
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = await workspaceToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let response = await fetch(`/api${path}`, { ...init, headers });
  if (token && response.status === 401) {
    const refreshed = await workspaceToken(token);
    headers.set('Authorization', `Bearer ${refreshed}`);
    response = await fetch(`/api${path}`, { ...init, headers });
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = body?.detail;
    const message = typeof detail === 'string' ? detail
      : Array.isArray(detail) ? detail.map((entry) => entry.msg).join(' · ')
        : `Request failed (${response.status})`;
    throw new RequestError(message, response.status, path);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

function send<T>(method: string, path: string, body?: object) {
  return request<T>(path, {
    method,
    ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}),
  });
}

export const post = <T,>(path: string, body?: object) => send<T>('POST', path, body);
export const patch = <T,>(path: string, body: object) => send<T>('PATCH', path, body);
export const remove = (path: string) => send<void>('DELETE', path);

export function money(amount: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
    .format(amount);
}

export function label(id: string) {
  return id.replaceAll('_', ' ').replace(/^./, (initial) => initial.toUpperCase());
}
