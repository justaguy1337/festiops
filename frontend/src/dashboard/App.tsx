import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { patch, post, request } from '../api';
import type { Event } from '../api';
import Mark from '../Mark';
import { CreateEvent, EventWorkspace } from './EventWorkspace';
import { GiftWorkspace } from './GiftWorkspace';
import { GraphWorkspace } from './GraphWorkspace';
import { LabWorkspace } from './LabWorkspace';
import { SynapseWorkspace } from './SynapseWorkspace';
import { Field, StatusLine, WorkspaceBoundary } from './ui';
import { useEventData } from './useEventData';
import type { Mutate, WorkspaceProps } from './useEventData';
import { useUrlState, WORKSPACES } from './useUrlState';
import type { WorkspaceId } from './useUrlState';
import AccountAccess from './AccountAccess';
import type { WorkspaceIdentity } from '../session';
import '../theme.css';

const VIEWS: Record<WorkspaceId, (props: WorkspaceProps) => ReactNode> = {
  event: EventWorkspace, giftchain: GiftWorkspace, graph: GraphWorkspace, synapse: SynapseWorkspace, lab: LabWorkspace,
};

export default function App() {
  return <AccountAccess>{(user, leave, markTrialUsed) => <Workspace key={user.mode === 'local' ? 'local' : user.id} user={user} leave={leave} markTrialUsed={markTrialUsed} />}</AccountAccess>;
}

function Workspace({ user, leave, markTrialUsed }: { user: WorkspaceIdentity; leave: () => void; markTrialUsed: () => void }) {
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [eventsError, setEventsError] = useState('');
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const url = useUrlState(events, !loading && !eventsError);
  // Only poll an id the API listed, so a stale `?event=` never reaches the event routes.
  const eventId = events.some((event) => event.id === url.eventId) ? url.eventId : '';
  const { data, connectionError, missingEvent } = useEventData(eventId, refresh);

  useEffect(() => {
    if (missingEvent && missingEvent === eventId) setRefresh((value) => value + 1);
  }, [missingEvent, eventId]);

  useEffect(() => { document.title = 'FestiOps · Live demo'; }, []);

  useEffect(() => {
    const controller = new AbortController();
    request<Event[]>('/events', { signal: controller.signal }).then((items) => {
      setEvents(items);
      setEventsError('');
    }).catch((failure: Error) => {
      if (!controller.signal.aborted) setEventsError(failure.message);
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [refresh]);

  const mutate: Mutate = async (action) => {
    setBusy(true);
    setError('');
    try {
      await action();
      setRefresh((value) => value + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The request could not be completed.');
    } finally { setBusy(false); }
  };

  function selectEvent(id: string) {
    url.selectEvent(id);
    setCreating(false);
    setError('');
  }

  // A successful poll proves the API is back, so a failed /events retry must not keep the alert up.
  useEffect(() => { if (data) setEventsError(''); }, [data]);

  const offline = connectionError || eventsError;
  const run = data?.run;
  const running = run?.status === 'pending' || run?.status === 'running';
  const status = run ? `${running ? 'Job' : 'Last job'} ${run.status} · revision ${run.project_revision}`
    : eventId && !data ? 'Loading event…' : 'No job running';
  const trialUsed = user.mode === 'supabase' && user.guest && (user.demo_used || events.length > 0);
  const showCreate = !loading && !trialUsed && (creating || (!events.length && !offline));
  const active = data?.plan.event;
  const View = VIEWS[url.workspace];
  const tabs = useRef<HTMLElement>(null);

  // On a narrow screen the tab row scrolls; keep the active tab on screen. Wait for fonts, which change tab widths.
  useEffect(() => {
    void document.fonts.ready.then(() =>
      tabs.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  }, [url.workspace, loading]);

  return <>
    <header className="sticky top-0 z-40 border-b border-rule bg-coal/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1344px] flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3.5 sm:px-8">
        <a href="/" aria-label="FestiOps home" className="caps flex items-center gap-3 text-[15px] font-semibold tracking-[0.3em] text-ivory no-underline"><Mark />FestiOps</a>
        {events.length > 0 && <div className="flex min-w-0 items-center gap-3">
          <label htmlFor="event-select" className="caps text-[13px] font-semibold text-stone">Event</label>
          <select id="event-select" className="field w-auto min-w-0 max-w-[16rem]" value={url.eventId}
            onChange={(change) => selectEvent(change.target.value)}>
            {events.map((event) => <option key={event.id} value={event.id}>{event.name}</option>)}
          </select>
        </div>}
        {!trialUsed && <button type="button" className="btn-line" onClick={() => { setCreating(true); setError(''); url.selectWorkspace('event'); }}>New event</button>}
        {user.mode === 'supabase' && <div className="ml-auto flex items-center gap-3">
          <span className="text-sm text-stone">{user.guest ? 'Guest demo' : user.email || 'Account'}</span>
          <button type="button" className="btn-line" onClick={leave}>{user.guest ? 'Sign in / register' : 'Sign out'}</button>
        </div>}
        <div className="min-w-0 lg:ml-auto">
          <StatusLine error={offline} retry={() => setRefresh((value) => value + 1)}>{status}</StatusLine>
        </div>
      </div>
    </header>

    <main className="mx-auto max-w-[1344px] px-5 pt-8 pb-24 sm:px-8">
      {url.notice && <p role="status" className="mt-0 mb-6 border-l-2 border-ember pl-4 text-stone">{url.notice}</p>}
      {loading && <p role="status" className="text-stone">Loading events…</p>}
      {!loading && !showCreate && active && <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="m-0 text-sm text-stone">{active.attendees} attendees · Revision {active.revision}
            {active.event_date && <> · <span className="font-mono">{active.event_date}</span></>}</p>
          {renaming === active.id ? <form className="mt-2 flex flex-wrap items-end gap-3" onSubmit={(event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get('name'));
            void mutate(async () => { await patch(`/events/${eventId}`, { name }); setRenaming(''); });
          }}>
            <Field label="Event name"><input className="field" name="name" defaultValue={active.name} required maxLength={200} autoFocus /></Field>
            <button className="btn-solid" disabled={busy}>Save name</button>
            <button type="button" className="btn-line" onClick={() => setRenaming('')}>Cancel</button>
          </form> : <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className="caps m-0 mt-1 text-[clamp(1.6rem,3.6vw,3.2rem)] leading-[1.04] font-semibold tracking-[0.05em] [overflow-wrap:anywhere]">{active.name}</h1>
            <button type="button" className="btn-line" onClick={() => setRenaming(active.id)}>Rename</button>
          </div>}
        </div>
        {active.active_run
          ? <span role="status" className={`caps text-[13px] font-semibold ${data?.plan.current ? 'text-leaf' : 'text-ivory'}`}>
            {data?.plan.current ? 'Plan current' : running ? 'Repair pending' : 'Plan needs review'}</span>
          : <button type="button" className="btn-solid" disabled={busy}
            onClick={() => void mutate(() => post(`/events/${eventId}/plan`))}>Run initial plan</button>}
      </div>}
      {!loading && <nav ref={tabs} aria-label="Workspace"
        className="-mx-1.5 -mt-1.5 mb-6.5 flex scroll-px-1.5 gap-2 overflow-x-auto p-1.5 [scrollbar-width:none]">
        {WORKSPACES.map(({ id, title }) => <a key={id} href={`#${id}`} className="tab shrink-0 no-underline"
          aria-current={id === url.workspace ? 'page' : undefined} onClick={() => setCreating(false)}>{title}</a>)}
      </nav>}
      {/* The Lab needs no event, so it wins over the create form. */}
      {/* Keyed so a crash resets on the next workspace or event, and no workspace state carries across events; the Lab needs no event, so its report survives an event change. */}
      {!loading && <WorkspaceBoundary key={url.workspace === 'lab' ? 'lab' : `${url.workspace}/${eventId}`}>{url.workspace === 'lab' ? <LabWorkspace />
        : showCreate ? <>
          {error && <p role="alert" className="mt-0 mb-6 border-l-2 border-ember pl-3 text-ivory">{error}</p>}
          <CreateEvent busy={busy} submit={(input) => void mutate(async () => {
            const event = await post<Event>('/events', input);
            if (user.mode === 'supabase' && user.guest) markTrialUsed();
            selectEvent(event.id);
            url.selectWorkspace('event');
          })} />
          {events.length > 0 && <button type="button" className="btn-line mt-4"
            onClick={() => { setCreating(false); setError(''); }}>Cancel</button>}
        </>
        : data ? <View key={eventId} eventId={eventId} data={data} mutate={mutate} busy={busy} error={error} />
          : trialUsed && !events.length ? <p className="text-stone">Your guest demo has ended. <button type="button" className="btn-line" onClick={leave}>Create an account</button> to plan more events.</p>
          : !offline && <p role="status" className="text-stone">Loading event…</p>}</WorkspaceBoundary>}
    </main>
  </>;
}
