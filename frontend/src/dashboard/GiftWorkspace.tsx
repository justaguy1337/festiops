import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { label, money, post, request } from '../api';
import type { Comparison, Item } from '../api';
import { Empty, Field, Rule } from './ui';
import type { WorkspaceProps } from './useEventData';

const tableCell = 'border-b border-rule px-3 py-2.5 text-left align-top';
const tableHead = `${tableCell} caps text-[13px] font-semibold text-stone`;
const qty = (items: Item[] | undefined, sku: string) => items?.find((item) => item.sku === sku)?.quantity ?? 0;

/** Allocation before and after the two latest published runs; read-only. */
function AllocationDiff({ eventId, before, after }: { eventId: string; before?: string; after?: string }) {
  const [comparison, setComparison] = useState<Comparison>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!before || !after) return;
    const controller = new AbortController();
    setError('');
    const params = new URLSearchParams({ before, after });
    request<Comparison>(`/events/${eventId}/run-comparison?${params}`, { signal: controller.signal })
      .then(setComparison).catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [eventId, before, after]);

  if (!before || !after) return <p className="m-0 text-stone">Comparison needs two published runs.</p>;
  if (error) return <p role="alert" className="m-0 border-l-2 border-ember pl-3 text-ivory">{error}</p>;
  if (comparison?.before.run.id !== before || comparison.after.run.id !== after) return <p className="m-0 text-stone">Loading comparison…</p>;
  const from = comparison.before.outputs?.allocation as Item[] | undefined;
  const to = comparison.after.outputs?.allocation as Item[] | undefined;
  if (!from || !to) return <p className="m-0 text-stone">Snapshot unavailable. One or both runs were published without an output snapshot.</p>;
  const skus = [...new Set([...from, ...to].map((item) => item.sku))];
  if (!skus.length) return <Empty>Both allocations are empty.</Empty>;
  return <div className="overflow-x-auto"><table className="w-full border-collapse text-[15px]">
    <caption className="sr-only">Allocation before and after</caption>
    <thead><tr><th className={tableHead}>Gift</th><th className={tableHead}>Before → after</th></tr></thead>
    <tbody>{skus.map((sku) => <tr key={sku}><th scope="row" className={`${tableCell} font-normal`}>{label(sku)}</th>
      <td className={`${tableCell} font-mono text-[13px]`}>{qty(from, sku)} → {qty(to, sku)}</td></tr>)}</tbody>
  </table></div>;
}

/** Gift allocations, recipients and stock reports. */
export function GiftWorkspace({ eventId, data, mutate, busy, error }: WorkspaceProps) {
  const { gifts, history } = data;
  const [selected, setSelected] = useState('mug');
  const [recipientId, setRecipientId] = useState('');
  const recipient = gifts.recipients.find((item) => item.id === recipientId);
  const fact = gifts.catalog.find((item) => item.entity === selected);
  const successful = history.runs.filter((run) => run.status === 'succeeded');
  const pickup = gifts.pickup ?? gifts.fulfilment?.result.pickup;
  function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    if (!fact) return;
    void mutate(() => post(`/events/${eventId}/updates`, {
      update_id: crypto.randomUUID(), entity_id: fact.entity, fact_id: fact.id, expected_version: fact.version,
      new_value: Number(fields.get('stock')), source: String(fields.get('source')),
    }));
  }
  return <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)] lg:gap-12">
    <div className="grid min-w-0 grid-cols-1 content-start gap-10">
      {error && <p role="alert" className="m-0 border-l-2 border-ember pl-3 text-ivory">{error}</p>}
      <Rule title="Gift allocations" intro={gifts.allocation && <span className={`caps text-[13px] font-semibold ${gifts.current ? 'text-leaf' : 'text-ivory'}`}>
        {gifts.current ? 'Current' : 'Last published'}</span>}>
        {gifts.allocation ? <div className="overflow-x-auto"><table className="w-full border-collapse text-[15px]">
          <thead><tr><th className={tableHead}>Gift</th><th className={tableHead}>Allocated</th><th className={tableHead}>Unit price</th></tr></thead>
          <tbody>{gifts.allocation.result.map((item) => <tr key={item.sku}><td className={tableCell}>{label(item.sku)}</td>
            <td className={tableCell}>{item.quantity}</td><td className={tableCell}>{money(item.unit_price)}</td></tr>)}</tbody>
        </table></div> : <p className="m-0 text-stone">No allocation has been published.</p>}
        {pickup && <p className="m-0 mt-4 text-stone">Pickup: {pickup}</p>}
        {gifts.fulfilment && <details className="mt-4"><summary className="min-h-6 cursor-pointer text-stone">
          Recipient assignments · {gifts.fulfilment.result.assignments.length}</summary>
          <ul className="m-0 mt-3 grid list-none gap-x-8 p-0 sm:grid-cols-2">{gifts.fulfilment.result.assignments.map((item) =>
            <li key={item.recipient_id} className="flex flex-wrap justify-between gap-3 border-b border-rule py-2">
              <span className="text-stone">{item.recipient_id}</span><strong className="font-normal">{label(item.sku)}</strong>
            </li>)}</ul>
        </details>}
      </Rule>

      <Rule title="Allocation before and after" intro="The two latest published runs.">
        <AllocationDiff eventId={eventId} before={successful[1]?.id} after={successful[0]?.id} />
      </Rule>

      <Rule title="Recipients">
        <div className="overflow-x-auto"><table className="w-full border-collapse text-[15px]">
          <caption className="sr-only">Recipients</caption>
          <thead><tr><th className={tableHead}>Recipient</th><th className={tableHead}>Prefers</th>
            <th className={tableHead}>Excludes</th><th className={tableHead}>Price limit</th></tr></thead>
          <tbody>{gifts.recipients.map((recipient) => <tr key={recipient.id}>
            <th scope="row" className={`${tableCell} font-normal`}>{recipient.id}</th>
            <td className={tableCell}>{recipient.preferred_skus.map(label).join(', ') || 'No preference'}</td>
            <td className={tableCell}>{recipient.excluded_skus.map(label).join(', ') || 'None'}</td>
            <td className={`${tableCell} whitespace-nowrap`}>{recipient.max_unit_price_inr === null ? 'No limit' : money(recipient.max_unit_price_inr)}</td>
          </tr>)}</tbody>
        </table></div>
        <div className="mt-5 grid gap-4">
          <Field label="Edit recipient"><select className="field" value={recipientId} onChange={(event) => setRecipientId(event.target.value)}>
            <option value="">Choose a recipient</option>
            {gifts.recipients.map((item) => <option key={item.id} value={item.id}>{item.id}</option>)}
          </select></Field>
          {recipient && <form key={`${recipient.id}/${data.plan.event.revision}`} className="grid gap-3" onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const limit = String(fields.get('limit'));
            const list = (name: string) => String(fields.get(name)).split(',').map((sku) => sku.trim()).filter(Boolean);
            void mutate(() => post(`/events/${eventId}/recipients`, {
              update_id: crypto.randomUUID(), expected_revision: data.plan.event.revision, source: 'Organiser recipient edit',
              recipient: { id: recipient.id, preferred_skus: list('preferred'), excluded_skus: list('excluded'),
                max_unit_price_inr: limit === '' ? null : Number(limit) },
            }));
          }}>
            <Field label="Preferred SKUs (comma separated)"><input className="field" name="preferred" defaultValue={recipient.preferred_skus.join(', ')} /></Field>
            <Field label="Excluded SKUs (comma separated)"><input className="field" name="excluded" defaultValue={recipient.excluded_skus.join(', ')} /></Field>
            <Field label="Recipient price limit (INR)"><input className="field" type="number" min="0" name="limit" defaultValue={recipient.max_unit_price_inr ?? ''} /></Field>
            <button className="btn-line" disabled={busy}>Save recipient preferences</button>
          </form>}
        </div>
      </Rule>
    </div>

    <aside aria-label="Stock" className="min-w-0 content-start lg:border-l lg:border-rule lg:pl-12">
      <Rule title="Report a stock change">
        <div className="grid gap-4">
          <Field label="Catalog item"><select className="field" value={selected} onChange={(event) => setSelected(event.target.value)}>
            {gifts.catalog.map((item) => <option key={item.id} value={item.entity}>{label(item.value.sku)}</option>)}
          </select></Field>
          {fact && <form key={`${fact.id}-${fact.version}`} className="grid gap-4" onSubmit={update}>
            <p className="m-0 text-stone">{fact.value.in_stock} available · Fact <span className="font-mono text-[13px]">v{fact.version}</span> · {fact.source}</p>
            <Field label="New available quantity"><input className="field" name="stock" type="number" defaultValue={fact.value.in_stock} min="0" required /></Field>
            <Field label="Source"><input className="field" name="source" defaultValue="Vendor confirmation" required maxLength={200} /></Field>
            <div><button className="btn-solid" disabled={busy}>Submit update</button></div>
          </form>}
          {fact && <form key={`price-${fact.id}-${fact.version}`} className="grid gap-3 border-t border-rule pt-4" onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            void mutate(() => post(`/events/${eventId}/gift-prices`, {
              update_id: crypto.randomUUID(), fact_id: fact.id, expected_version: fact.version,
              unit_price: Number(fields.get('price')), source: 'Vendor price confirmation',
            }));
          }}>
            <Field label="New gift unit price (INR)"><input className="field" name="price" type="number" min="0" defaultValue={fact.value.unit_price} required /></Field>
            <button className="btn-line" disabled={busy}>Save gift price</button>
          </form>}
        </div>
      </Rule>
    </aside>
  </div>;
}
