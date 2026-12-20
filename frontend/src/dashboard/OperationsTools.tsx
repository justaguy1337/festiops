import { useEffect, useState } from 'react';
import { post, request } from '../api';
import { Field, Rule } from './ui';
import type { WorkspaceProps } from './useEventData';

type Resource = { id: string; name: string; kind?: string; capacity: number; cost_inr: number;
  available: boolean; opens_at?: number; closes_at?: number };
type Inventory = { revision: number; supplies: Resource[]; venues: Resource[] };
type Notice = { id: string; message: string; kind: string; read_at: string | null; trigger: string | null };
type Action = { id: string; revision: number; kind: string; payload: { message: string };
  approved_at: number | null; receipt: string | null };
type Preview = { name: string; sha256: string; revision: number; observations: {
  field: string; value: number | string; current: number | string; page: number | null; conflict: boolean
}[] };

export function OperationsTools({ eventId, data, mutate, busy }: WorkspaceProps) {
  const path = `/events/${eventId}`;
  const [inventory, setInventory] = useState<Inventory>();
  const [notices, setNotices] = useState<Notice[]>([]);
  const [actions, setActions] = useState<Action[]>([]);
  const [resource, setResource] = useState<Resource>();
  const [preview, setPreview] = useState<Preview>();
  const [uploaded, setUploaded] = useState<{name: string; content: string}>();
  const [error, setError] = useState('');
  const [backgroundError, setBackgroundError] = useState('');
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([request<Inventory>(`${path}/inventory`, { signal: controller.signal }),
      request<Notice[]>(`${path}/notifications`, { signal: controller.signal }),
      request<Action[]>(`${path}/actions`, { signal: controller.signal })])
      .then(([items, messages, pending]) => { setInventory(items); setNotices(messages); setActions(pending); setBackgroundError(''); })
      .catch(() => { if (!controller.signal.aborted) setBackgroundError('Inventory and notifications are temporarily unavailable.'); });
    return () => controller.abort();
  }, [path, data, refresh]);

  return <>
    <Rule title="Notifications">
      {notices.length ? <ul className="grid gap-2">
        {notices.map((notice) => <li key={notice.id} className="border-b border-rule pb-2">
          <p>{notice.trigger && <span className="text-stone">{notice.trigger} · </span>}{notice.message}</p>
          {!notice.read_at && <button type="button" className="btn-line" onClick={() => void mutate(async () => {
            await fetch(`/api${path}/notifications/${encodeURIComponent(notice.id)}/read`, { method: 'POST' })
              .then((response) => { if (!response.ok) throw new Error('Could not mark notification read'); });
            setRefresh((value) => value + 1);
          })}>Mark read</button>}
        </li>)}
      </ul> : <p>No notifications yet.</p>}
    </Rule>
    <Rule title="Booking and notification requests" intro="Delivery here records a local simulated receipt. Approve each request before delivery.">
      <form className="grid gap-3" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        void mutate(async () => {
          await post(`${path}/actions`, { action_id: crypto.randomUUID(), revision: data.plan.event.revision,
            kind: fields.get('kind'), message: fields.get('message') });
          form.reset();
        });
      }}>
        <Field label="Action type"><select className="field" name="kind">
          <option value="booking_request">Booking request</option>
          <option value="booking_cancellation">Booking cancellation</option>
          <option value="notification">Notification</option>
        </select></Field>
        <Field label="Action details"><input className="field" name="message" maxLength={200} required /></Field>
        <button className="btn-line" disabled={busy || !data.plan.current}>Queue action</button>
      </form>
      <ul className="mt-4 grid gap-3">
        {actions.map((action) => <li key={action.id} className="border-b border-rule pb-2">
          <p>{action.payload.message} · Revision {action.revision}</p>
          {action.receipt ? <p>Simulated delivery recorded: {action.receipt}</p>
            : action.approved_at === null ? <button className="btn-line" disabled={busy || action.revision !== data.plan.event.revision}
              onClick={() => void mutate(() => post(`${path}/actions/${action.id}/approve`))}>Approve action</button>
            : <button className="btn-line" disabled={busy || !data.plan.current || action.revision !== data.plan.event.revision}
              onClick={() => void mutate(() => post(`${path}/actions/${action.id}/deliver`))}>Deliver locally</button>}
        </li>)}
      </ul>
    </Rule>
    <Rule title="Resource inventory" intro="Configure event-specific venues, vendors and equipment.">
      {backgroundError && <p role="status">{backgroundError}</p>}
      {!inventory ? <p>Loading inventory…</p> : <>
        <Field label="Resource to edit"><select className="field" value={resource?.id ?? ''}
          onChange={(event) => setResource([...inventory.supplies, ...inventory.venues]
            .find((item) => item.id === event.target.value))}>
          <option value="">New resource</option>
          {[...inventory.supplies, ...inventory.venues].map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></Field>
        <form key={resource?.id ?? 'new'} className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          void mutate(() => post(`${path}/inventory`, {
            update_id: crypto.randomUUID(), expected_revision: inventory.revision, source: 'Organiser inventory edit',
            id: String(fields.get('id')), name: String(fields.get('name')), kind: String(fields.get('kind')),
            capacity: Number(fields.get('capacity')), cost_inr: Number(fields.get('cost')),
            opens_at: Number(fields.get('opens')), closes_at: Number(fields.get('closes')),
            available: fields.has('available'),
            shared: fields.has('shared'),
            quantity: Number(fields.get('quantity') ?? 1),
          }));
        }}>
          <Field label="Resource ID"><input className="field" name="id" required defaultValue={resource?.id} /></Field>
          <Field label="Resource name"><input className="field" name="name" required defaultValue={resource?.name} /></Field>
          <Field label="Resource type"><select className="field" name="kind" defaultValue={resource?.kind ?? 'venue'}>
            {['venue', 'catering', 'projector', 'table'].map((kind) => <option key={kind}>{kind}</option>)}
          </select></Field>
          <Field label="Resource capacity"><input className="field" type="number" min="1" name="capacity" defaultValue={resource?.capacity ?? 1} required /></Field>
          {!resource && <Field label="Equipment units" hint="For multiple pieces of equipment, each unit receives a separate ID.">
            <input className="field" type="number" min="1" max="20" name="quantity" defaultValue="1" required />
          </Field>}
          <Field label="Resource cost (INR)"><input className="field" type="number" min="0" name="cost" defaultValue={resource?.cost_inr ?? 0} required /></Field>
          <Field label="Opens (minutes after midnight)"><input className="field" type="number" min="0" max="1439" name="opens" defaultValue={resource?.opens_at ?? 960} required /></Field>
          <Field label="Closes (minutes after midnight)"><input className="field" type="number" min="1" max="1440" name="closes" defaultValue={resource?.closes_at ?? 1320} required /></Field>
          <label><input type="checkbox" name="available" defaultChecked={resource?.available ?? true} /> Available</label>
          <label><input type="checkbox" name="shared" /> Apply to all dated events in this workspace</label>
          <button className="btn-line" disabled={busy}>Save resource</button>
        </form>
      </>}
    </Rule>
    <Rule title="Review a document" intro="Upload a TXT, Markdown, CSV or PDF containing labelled attendees, budget_inr or start values.">
      {error && <p role="alert">{error}</p>}
      <Field label="Planning document"><input className="field" type="file" accept=".txt,.md,.csv,.pdf"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (!file) return;
          setPreview(undefined);
          setUploaded(undefined);
          if (file.size > 2_000_000) { setError('Document is too large.'); return; }
          const reader = new FileReader();
          reader.onload = () => {
            const document = { name: file.name, content: String(reader.result).split(',')[1] };
            setUploaded(document);
            void post<Preview>(`${path}/documents/preview`, document)
              .then(setPreview).catch((failure: Error) => setError(failure.message));
          };
          reader.readAsDataURL(file);
        }} /></Field>
      {preview && <ul className="grid gap-2">
        {preview.observations.map((item, index) => <li key={index}>
          <p>{item.field}: {item.value} (current: {item.current}){item.conflict ? ' · Conflicting observation' : ''}{item.page ? ` · Page ${item.page}` : ''}</p>
          <button className="btn-line" disabled={busy || !item.conflict || !data.plan.event.published_revision}
            onClick={() => void mutate(() => post(`${path}/documents/accept`, {
              ...uploaded, observation: index,
              update_id: crypto.randomUUID(), expected_revision: preview.revision,
            }))}>Accept observation</button>
        </li>)}
        {!preview.observations.length && <li>No supported planning fields found.</li>}
      </ul>}
    </Rule>
  </>;
}
