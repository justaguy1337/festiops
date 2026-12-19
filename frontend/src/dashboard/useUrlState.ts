import { useEffect, useState } from 'react';
import type { Event } from '../api';

export type WorkspaceId = 'event' | 'giftchain' | 'graph' | 'synapse' | 'lab';

export const WORKSPACES: { id: WorkspaceId; title: string }[] = [
  { id: 'event', title: 'Event' },
  { id: 'giftchain', title: 'GiftChain' },
  { id: 'graph', title: 'Graph' },
  { id: 'synapse', title: 'SYNAPSE' },
  { id: 'lab', title: 'Evaluation Lab' },
];

const hashId = () => location.hash.slice(1);
const isWorkspace = (id: string): id is WorkspaceId => WORKSPACES.some((item) => item.id === id);

/** Keeps the selected event (`?event=`) and workspace (`#hash`) in the URL. */
export function useUrlState(events: Event[], resolved: boolean) {
  const [eventId, setEventId] = useState(() => new URLSearchParams(location.search).get('event') ?? '');
  // Raw hash until validated; an unknown one falls back once events are known.
  const [hash, setHash] = useState(hashId);
  const [notice, setNotice] = useState('');
  const workspace: WorkspaceId = isWorkspace(hash) ? hash : 'event';

  useEffect(() => {
    const follow = () => {
      const next = hashId();
      const shown = events.find((event) => event.id === eventId);
      setHash(isWorkspace(next) ? next : 'event');
      // State may already be 'event', so the write-back effect would not run: rewrite the hash here.
      if (!isWorkspace(next)) history.replaceState(null, '', `${location.pathname}${location.search}#event`);
      setNotice(!isWorkspace(next) && shown ? `That event or view no longer exists; showing ${shown.name}.` : '');
    };
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [events, eventId]);

  // Validate only when the event list changes, so a just-created event is not rejected before the list reloads.
  useEffect(() => {
    if (!resolved) return;
    if (!events.length) {
      if (eventId) {
        setEventId('');
        setNotice('That event no longer exists. Create an event to continue.');
        history.replaceState(null, '', `${location.pathname}#${workspace}`);
      }
      return;
    }
    const known = events.find((event) => event.id === eventId);
    const shown = known ?? events[0];
    if ((eventId && !known) || (hash && !isWorkspace(hash))) {
      setNotice(`That event or view no longer exists; showing ${shown.name}.`);
    }
    if (!known) setEventId(shown.id);
    if (!isWorkspace(hash)) setHash('event');
  }, [events, resolved]);

  useEffect(() => {
    if (!eventId || !events.some((event) => event.id === eventId)) return;
    const url = `${location.pathname}?event=${encodeURIComponent(eventId)}#${workspace}`;
    if (url !== `${location.pathname}${location.search}${location.hash}`) history.replaceState(null, '', url);
  }, [eventId, workspace, events]);

  return {
    eventId, workspace, notice,
    selectEvent(id: string) { setEventId(id); setNotice(''); },
    selectWorkspace(id: WorkspaceId) { setHash(id); setNotice(''); },
  };
}
