import { useState } from 'react';
import type { FormEvent } from 'react';
import { label, money, post, remove } from '../api';
import type { Booking, Budget, Logistics, Schedule, Venue } from '../api';
import { Field, Rule } from './ui';
import type { WorkspaceProps } from './useEventData';
import { OperationsTools } from './OperationsTools';

type SlotEdit = { activity: string; start: string; end: string; source: string };

const tableCell = 'border-b border-rule px-3 py-2.5 text-left align-top';
const tableHead = `${tableCell} caps text-[13px] font-semibold text-stone`;

export function CreateEvent({ busy, submit }: { busy: boolean; submit: (input: object) => void }) {
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const goal = String(data.get('goal') ?? '').trim();
    const eventDate = data.get('event_date');
    submit({ name: data.get('name'), attendees: Number(data.get('attendees')),
      volunteer_count: Number(data.get('volunteers')), budget_inr: Number(data.get('budget')),
      template: data.get('template'),
      ...(goal ? { goal } : {}), ...(eventDate ? { event_date: eventDate } : {}) });
  }
  return <form className="grid max-w-[44rem] gap-5" onSubmit={create}>
    <h2 className="caps-head m-0 text-lg font-medium">Create an event</h2>
    <Field label="Event name"><input className="field" name="name" defaultValue="Christmas celebration" required maxLength={200} /></Field>
    <Field label="Event template"><select className="field" name="template" onChange={(event) => {
      const presets: Record<string, [string, number, number, number]> = {
        festival: ['College festival', 120, 20, 50000], conference: ['Campus conference', 100, 12, 50000],
        workshop: ['Campus workshop', 40, 6, 45000], cultural: ['Cultural celebration', 120, 18, 50000],
      };
      const fields = event.currentTarget.form?.elements;
      if (fields) {
        const values = presets[event.target.value];
        ['name', 'attendees', 'volunteers', 'budget'].forEach((key, index) => {
          const field = fields.namedItem(key);
          if (field instanceof HTMLInputElement) field.value = String(values[index]);
        });
      }
    }}>
      <option value="festival">College festival</option><option value="conference">Conference</option>
      <option value="workshop">Workshop</option><option value="cultural">Cultural event</option>
    </select></Field>
    <div className="grid gap-5 sm:grid-cols-3">
      <Field label="Attendees"><input className="field" name="attendees" type="number" min="1" defaultValue="120" required /></Field>
      <Field label="Volunteers"><input className="field" name="volunteers" type="number" min="0" max="120" defaultValue="20" required /></Field>
      <Field label="Budget (INR)"><input className="field" name="budget" type="number" min="0" defaultValue="50000" required /></Field>
    </div>
    <Field label="Event date (optional)" hint="Events on the same date share vendor and equipment availability.">
      <input className="field" type="date" name="event_date" />
    </Field>
    <details className="border border-rule px-4 py-3">
      <summary className="caps min-h-6 cursor-pointer text-[13px] font-semibold text-stone">Natural-language planning</summary>
      <div className="mt-4"><Field label="Goal (local deterministic planner)" hint="Example: Plan a Christmas celebration for 120 attendees and draft a guest brief. Confirm any counts and budget in the fields above.">
        <textarea className="field" name="goal" maxLength={1400} rows={3} />
      </Field></div>
    </details>
    <div><button className="btn-solid" disabled={busy}>Create event</button></div>
  </form>;
}

function LogisticsPanel({ logistics, current, canEdit, busy, markUnavailable, editSlot }: {
  logistics: Logistics; current: boolean; canEdit: boolean; busy: boolean; markUnavailable: (supplyId: string) => void;
  editSlot: (edit: SlotEdit) => void;
}) {
  const { vendor, equipment } = logistics;
  const [editing, setEditing] = useState<Booking | null>(null);
  return <Rule title="Vendors and equipment" intro={<>
    <span className="font-mono text-[13px]">{money(logistics.cost_inr)}</span>
    {!current && <p className="m-0 mt-1">Showing the last published logistics schedule.</p>}
  </>}>
    <div className="overflow-x-auto"><table className="w-full border-collapse text-[15px]">
      <thead><tr><th className={tableHead}>Activity</th><th className={tableHead}>Supplier or equipment</th>
        <th className={tableHead}>Time</th><th className={tableHead}>Cost</th>{canEdit && <th className={tableHead}>Actions</th>}</tr></thead>
      <tbody>{[vendor, ...equipment].map((booking) => <tr key={`${booking.activity}-${booking.id}`}>
        <td className={tableCell}>{booking.activity}</td>
        <td className={tableCell}>{booking.name}{booking.id === vendor.id && <small className="text-stone"> · Serves {vendor.capacity}</small>}</td>
        <td className={`${tableCell} font-mono text-[13px] whitespace-nowrap`}>{booking.start}–{booking.end}</td>
        <td className={`${tableCell} whitespace-nowrap`}>{money(booking.cost_inr)}</td>
        {canEdit && <td className={tableCell}><div className="flex gap-2">
          {current && <button type="button" className="btn-line min-h-7! px-3! py-1! text-[12px]! whitespace-nowrap" disabled={busy} onClick={() => markUnavailable(booking.id)}
            aria-label={`Mark ${booking.name} unavailable`}>Mark unavailable</button>}
          <button type="button" className="btn-line min-h-7! px-3! py-1! text-[12px]! whitespace-nowrap" disabled={busy} onClick={() => setEditing(booking)}
            aria-label={`Edit ${booking.activity} time`}>Edit time</button>
        </div></td>}
      </tr>)}</tbody>
    </table></div>
    {canEdit && editing && <form key={editing.activity} className="mt-6 grid gap-4 border-l-2 border-wire pl-4" onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      editSlot({ activity: editing.activity, start: String(fields.get('start')), end: String(fields.get('end')),
        source: String(fields.get('source')) });
      setEditing(null);
    }}>
      <h3 className="caps-head m-0 text-[15px] font-medium">Edit {editing.activity}</h3>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Slot start"><input className="field" type="time" name="start" defaultValue={editing.start} required /></Field>
        <Field label="Slot end"><input className="field" type="time" name="end" defaultValue={editing.end} required /></Field>
        <Field label="Source"><input className="field" name="source" defaultValue="Organiser schedule edit" maxLength={200} required /></Field>
      </div>
      <div className="flex flex-wrap gap-3">
        <button className="btn-solid" disabled={busy}>Save schedule slot</button>
        <button type="button" className="btn-line" onClick={() => setEditing(null)}>Close</button>
      </div>
    </form>}
  </Rule>;
}

/** Deleting is permanent, so it asks for the event name and waits for any running job to be cancelled. */
function DeleteEvent({ name, running, busy, onDelete }: {
  name: string; running: boolean; busy: boolean; onDelete: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  return <Rule title="Delete event" intro="Removes the event, its runs and its vendor bookings. This cannot be undone.">
    {running ? <p className="m-0 text-stone">A job is running. <a href="#synapse">Cancel it in SYNAPSE</a> before deleting.</p>
      : !confirming ? <div><button type="button" className="btn-line" onClick={() => setConfirming(true)}>Delete event</button></div>
        : <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); if (typed === name) onDelete(); }}>
          <Field label="Type the event name to confirm" hint={name}>
            <input className="field" value={typed} onChange={(change) => setTyped(change.target.value)} autoComplete="off" autoFocus />
          </Field>
          <div className="flex flex-wrap gap-3">
            <button className="btn-solid" disabled={busy || typed !== name}>Delete permanently</button>
            <button type="button" className="btn-line" onClick={() => { setConfirming(false); setTyped(''); }}>Cancel</button>
          </div>
        </form>}
  </Rule>;
}

/** The event plan on the left; disruptions, planning edits, recent recoveries and approval on the right. */
export function EventWorkspace({ eventId, data, mutate, busy, error }: WorkspaceProps) {
  const { plan, gifts, run, history } = data;
  const path = `/events/${eventId}`;
  const send = (route: string, body: object) => void mutate(() => post(`${path}/${route}`, {
    ...body, update_id: crypto.randomUUID(), expected_revision: plan.event.revision,
  }));
  const budget = plan.decisions.budget?.result as Budget | undefined;
  const venue = plan.decisions.venue?.result as Venue | string | undefined;
  const venueId = typeof venue === 'string' ? 'auditorium' : venue?.id;
  const schedule = plan.decisions.schedule?.result as Schedule | undefined;
  const volunteers = plan.volunteer_ids ?? [];
  const running = run?.status === 'pending' || run?.status === 'running';
  const canEdit = plan.event.published_revision !== null && !running;
  // Reset forms whose defaults come from the plan when its revision changes; the shell remounts per event.
  const formKey = plan.event.revision;
  const canDisrupt = plan.current && (!!venueId || volunteers.length > 0);

  return <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)] lg:gap-12">
    <div className="grid min-w-0 grid-cols-1 content-start gap-10">
      {error && <p role="alert" className="m-0 border-l-2 border-ember pl-3 text-ivory">{error}</p>}
      {run?.status === 'failed' && <div role="alert" className="border-l-2 border-ember pl-3">
        <strong className="caps text-[15px] font-semibold text-ivory">Repair could not be published</strong>
        <p className="m-0 mt-1">{run.error}</p>
        {plan.event.published_revision && <p className="m-0 mt-1 text-stone">Showing the last published plan, revision {plan.event.published_revision}.</p>}
      </div>}

      <dl className="m-0 grid grid-cols-1 gap-px border border-rule bg-rule sm:grid-cols-3">
        {[['Event spend', budget ? money(budget.total_inr) : '—'],
          ['Budget remaining', budget ? money(budget.remaining_inr) : '—'],
          ['Assigned gifts', gifts.fulfilment?.result.assignments.length ?? '—']].map(([name, value]) =>
          <div key={name} className="bg-coal px-5 py-4">
            <dt className="caps text-[13px] font-semibold text-stone">{name}</dt>
            <dd className="m-0 mt-1 text-[1.75rem] leading-tight font-medium">{value}</dd>
          </div>)}
      </dl>

      {venue && <Rule title={plan.current ? 'Current venue' : 'Last published venue'}>
        <p className="m-0 text-xl font-medium">{typeof venue === 'string' ? venue : venue.name}</p>
        {typeof venue !== 'string' && <p className="m-0 mt-1 text-stone">Capacity: {venue.capacity} · Venue cost: {money(venue.cost_inr)}</p>}
      </Rule>}

      {schedule && <Rule title="Volunteer roster" intro={<>
        <span>{volunteers.length} active</span>
        {!plan.current && schedule.duties && <p className="m-0 mt-1">Showing the last published duty assignments.</p>}
      </>}>
        {schedule.duties && <ul aria-label="Duty assignments" className="m-0 grid list-none gap-x-8 p-0 sm:grid-cols-2">
          {schedule.duties.map(({ duty, volunteer_id }) => <li key={duty}
            className="flex flex-wrap justify-between gap-3 border-b border-rule py-2.5">
            <span className="text-stone">{duty}</span><strong className="font-normal">{volunteer_id ?? 'Organiser'}</strong>
          </li>)}
        </ul>}
      </Rule>}

      {schedule?.logistics && <LogisticsPanel key={formKey} logistics={schedule.logistics} current={plan.current} canEdit={canEdit}
        busy={busy} markUnavailable={(supply_id) => send('supply-disruptions', { supply_id, source: 'Organiser availability report' })}
        editSlot={(edit) => send('schedule-edits', edit)} />}

      <Rule title="Plan decisions" intro={plan.event.published_revision ? `Published revision ${plan.event.published_revision}` : 'Awaiting first run'}>
        {Object.keys(plan.decisions).length === 0 ? <p className="m-0 text-stone">Run the initial plan to see its decisions here.</p>
          : <ul className="m-0 grid list-none p-0">{Object.entries(plan.decisions).map(([id, decision]) => {
            const state = plan.stale.includes(id) ? 'Needs review' : run?.trace?.revalidated.includes(id) ? 'Revalidated'
              : run?.trace?.reused.includes(id) ? 'Preserved' : 'Current';
            return <li key={id} className="flex flex-wrap items-baseline justify-between gap-3 border-b border-rule py-3">
              <span><strong className="font-medium">{label(id)}</strong>
                <small className="ml-3 text-stone">{label(decision.contract.agent_id)} · <span className="font-mono">v{decision.version}</span></small></span>
              <span className={`caps text-[13px] font-semibold ${state === 'Needs review' ? 'text-ivory' : 'text-leaf'}`}>{state}</span>
            </li>;
          })}</ul>}
      </Rule>
    </div>

    <aside aria-label="Changes and recoveries" className="grid min-w-0 grid-cols-1 content-start gap-10 lg:border-l lg:border-rule lg:pl-12">
      {/* The single lit orange element; an error alert takes over that role. */}
      {running && plan.stale.length > 0 && <p className={`m-0 border-l-2 pl-4 text-stone ${error || run?.status === 'failed' ? 'border-wire' : 'border-ember'}`}>
        Waiting to rerun: {plan.stale.map(label).join(', ')}</p>}
      {run?.status === 'succeeded' && plan.current && run.approved_at === null && <p className="m-0 border-l-2 border-forest pl-4">
        Revision {run.project_revision} awaits approval. <a href="#synapse" className="text-leaf">Review in SYNAPSE</a></p>}

      {canDisrupt && <Rule title="Disruptions" intro="Report what changed. Only the affected tasks rerun. Mark a supplier unavailable from its row in Vendors and equipment.">
        <div className="grid gap-8">
          {venueId && <form className="grid gap-4" onSubmit={(event) => {
            event.preventDefault();
            send('venue-cancellations', { venue_id: venueId, source: String(new FormData(event.currentTarget).get('source')) });
          }}>
            <Field label="Cancellation source"><input className="field" name="source" defaultValue="Venue cancellation notice" required maxLength={200} /></Field>
            <div><button className="btn-line" disabled={busy}>Cancel current venue</button></div>
          </form>}
          {volunteers.length > 0 && <form key={formKey} className="grid gap-4" onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            send('volunteer-cancellations', { volunteer_id: String(fields.get('volunteer')), source: String(fields.get('source')) });
          }}>
            <Field label="Volunteer who cancelled"><select className="field" name="volunteer">
              {volunteers.map((id) => <option key={id} value={id}>{id}</option>)}
            </select></Field>
            <Field label="Cancellation source"><input className="field" name="source" defaultValue="Volunteer cancellation notice" required maxLength={200} /></Field>
            <div><button className="btn-line" disabled={busy}>Report volunteer cancellation</button></div>
          </form>}
        </div>
      </Rule>}

      {canEdit && <Rule title="Planning inputs">
        <form key={formKey} className="grid gap-4" onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          send('planning-edits', { attendees: Number(fields.get('attendees')), budget_inr: Number(fields.get('budget')),
            start: String(fields.get('start')), source: String(fields.get('source')) });
        }}>
          <Field label="Attendee count"><input className="field" name="attendees" type="number" min="1" defaultValue={plan.event.attendees} required /></Field>
          <Field label="Event start"><input className="field" name="start" type="time" defaultValue={plan.planning_inputs.start} required /></Field>
          <Field label="Budget limit (INR)"><input className="field" name="budget" type="number" min="0" defaultValue={plan.planning_inputs.budget_inr} required /></Field>
          <Field label="Planning change source"><input className="field" name="source" defaultValue="Organiser planning edit" maxLength={200} required /></Field>
          <div><button className="btn-line" disabled={busy}>Save planning inputs</button></div>
        </form>
      </Rule>}

      {canEdit && <Rule title="Event details" intro="A new date or roster size reruns only the tasks that depend on it.">
        <form key={formKey} className="grid gap-4" onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          send('detail-edits', { volunteer_count: Number(fields.get('volunteers')),
            event_date: String(fields.get('date')) || null, source: String(fields.get('source')) });
        }}>
          <Field label="Volunteers"><input className="field" name="volunteers" type="number" min="0"
            max={Math.min(120, plan.event.attendees)} defaultValue={volunteers.length} required /></Field>
          <Field label="Event date" hint="Leave empty for no date. Events on the same date share vendors and equipment.">
            <input className="field" name="date" type="date" defaultValue={plan.event.event_date ?? ''} /></Field>
          <Field label="Details change source"><input className="field" name="source" defaultValue="Organiser details edit" maxLength={200} required /></Field>
          <div><button className="btn-line" disabled={busy}>Save event details</button></div>
        </form>
      </Rule>}

      <Rule title="Recent recoveries">
        {history.runs.length ? <ul aria-label="Recent recoveries" className="m-0 grid list-none p-0">
          {history.runs.slice(0, 5).map((item) => <li key={item.id} className="border-b border-rule py-3">
            <span className="font-mono text-[13px] text-stone">Revision {item.project_revision}</span>
            <span className={`caps ml-3 text-[13px] font-semibold ${item.status === 'succeeded' ? 'text-leaf' : 'text-stone'}`}>{label(item.status)}</span>
            <p className="m-0 mt-1 text-[15px]">{[item.trigger, item.source].filter(Boolean).join(' · ') || 'Trigger and source unavailable'}</p>
          </li>)}
        </ul> : <p className="m-0 text-stone">No runs yet.</p>}
      </Rule>

      <OperationsTools eventId={eventId} data={data} mutate={mutate} busy={busy} error={error} />
      <DeleteEvent name={plan.event.name} running={running} busy={busy}
        onDelete={() => void mutate(() => remove(path))} />
    </aside>
  </div>;
}
