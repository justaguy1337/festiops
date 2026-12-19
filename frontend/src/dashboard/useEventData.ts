import { useEffect, useState } from 'react';
import { RequestError, request } from '../api';
import type { GiftPlan, Graph, History, Plan, Run } from '../api';

export type EventData = { plan: Plan; gifts: GiftPlan; graph: Graph; run: Run | null; history: History };
export type Mutate = (action: () => Promise<unknown>) => Promise<void>;
/** Props every workspace receives from the shell. */
export type WorkspaceProps = { eventId: string; data: EventData; mutate: Mutate; busy: boolean; error: string };

const POLL_MS = 1200;

/** Polls one event's plan, gifts, graph, active run and run history. */
export function useEventData(eventId: string, refresh: number) {
  const [loaded, setLoaded] = useState<{ id: string; data: EventData } | null>(null);
  const [connectionError, setConnectionError] = useState('');
  const [missingEvent, setMissingEvent] = useState('');

  useEffect(() => {
    if (!eventId) return;
    const controller = new AbortController();
    let timer = 0;
    const path = `/events/${eventId}`;
    async function poll() {
      try {
        const init = { signal: controller.signal };
        const [plan, gifts, graph, history] = await Promise.all([
          request<Plan>(`${path}/plan`, init), request<GiftPlan>(`${path}/gifts`, init),
          request<Graph>(`${path}/graph`, init), request<History>(`${path}/runs`, init),
        ]);
        const run = plan.event.active_run ? await request<Run>(`/runs/${plan.event.active_run}`, init) : null;
        if (!controller.signal.aborted) {
          setLoaded({ id: eventId, data: { plan, gifts, graph, run, history } });
          setConnectionError('');
          setMissingEvent('');
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          if (failure instanceof RequestError && failure.status === 404 && failure.path.startsWith(`${path}/`)) {
            setLoaded(null);
            setMissingEvent(eventId);
            setConnectionError('');
            controller.abort();
          } else {
            setConnectionError(failure instanceof Error ? failure.message : String(failure));
          }
        }
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(poll, POLL_MS);
      }
    }
    void poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [eventId, refresh]);

  // Never hand back the previous event's data while the new one loads.
  return { data: loaded?.id === eventId ? loaded.data : null, connectionError, missingEvent };
}
