import { useEffect, useState } from 'react';
import { DECISIONS, SCENARIOS } from './scenarios';
import type { Decision, Scenario } from './scenarios';

type Point = [number, number];
type Layout = {
  box: [number, number];
  // Node size; on narrow screens labels sit inside wider boxes so they never meet a wire.
  size: [number, number];
  inside: boolean;
  nodes: Record<Decision | 'publish', Point>;
  facts: Record<Scenario['id'], Point>;
  factWire: Record<Scenario['id'], string>;
  wires: { id: string; from: Decision; to: Decision | 'publish'; d: string }[];
  // Branch points where two wires leave one shared trunk.
  junctions: { at: Point; wires: string[] }[];
  label: (id: Decision | 'publish', point: Point) => { x: number; y: number; anchor: 'start' | 'middle' | 'end' };
  factLabel: (point: Point) => { x: number; y: number; anchor: 'start' | 'end' };
};

// Edges mirror the task dependencies in festiops/demo.py: schedule<-venue, fulfilment<-allocation,
// budget<-venue+schedule+allocation. "publish" is the lease-fenced write that follows the last task.
const WIDE: Layout = {
  box: [1200, 480],
  size: [48, 48],
  inside: false,
  nodes: { venue: [380, 120], schedule: [640, 120], allocation: [380, 320], fulfilment: [640, 390], budget: [900, 240], publish: [1120, 240] },
  facts: { venue: [96, 120], stock: [96, 320], conflict: [96, 40] },
  factWire: { venue: 'M120 120H356', stock: 'M120 320H356', conflict: 'M120 40H640V96' },
  wires: [
    { id: 'v-s', from: 'venue', to: 'schedule', d: 'M404 120H616' },
    { id: 'v-b', from: 'venue', to: 'budget', d: 'M404 120H520V228H876' },
    { id: 's-b', from: 'schedule', to: 'budget', d: 'M664 120H900V216' },
    { id: 'a-b', from: 'allocation', to: 'budget', d: 'M404 320H812V252H876' },
    { id: 'a-f', from: 'allocation', to: 'fulfilment', d: 'M404 320H590V390H616' },
    { id: 'b-p', from: 'budget', to: 'publish', d: 'M924 240H1096' },
    { id: 'f-p', from: 'fulfilment', to: 'publish', d: 'M664 390H1120V264' },
  ],
  junctions: [{ at: [520, 120], wires: ['v-s', 'v-b'] }, { at: [590, 320], wires: ['a-b', 'a-f'] }],
  label: (id, [x, y]) => id === 'publish' ? { x, y: y + 50, anchor: 'middle' } : { x: x - 24, y: y + 46, anchor: 'start' },
  factLabel: ([x, y]) => ({ x: x - 24, y: y + 46, anchor: 'start' }),
};

const TALL: Layout = {
  box: [360, 545],
  size: [150, 50],
  inside: true,
  nodes: { venue: [95, 130], allocation: [265, 130], schedule: [95, 260], fulfilment: [265, 260], budget: [180, 390], publish: [180, 510] },
  facts: { venue: [95, 36], stock: [265, 36], conflict: [95, 36] },
  factWire: { venue: 'M95 54V105', stock: 'M265 54V105', conflict: 'M77 36H4V260H20' },
  wires: [
    { id: 'v-s', from: 'venue', to: 'schedule', d: 'M95 155V235' },
    { id: 'v-b', from: 'venue', to: 'budget', d: 'M20 130H12V390H105' },
    { id: 's-b', from: 'schedule', to: 'budget', d: 'M95 285V340H160V365' },
    { id: 'a-b', from: 'allocation', to: 'budget', d: 'M340 130H350V390H255' },
    { id: 'a-f', from: 'allocation', to: 'fulfilment', d: 'M265 155V235' },
    { id: 'b-p', from: 'budget', to: 'publish', d: 'M180 415V485' },
    { id: 'f-p', from: 'fulfilment', to: 'publish', d: 'M265 285V450H200V485' },
  ],
  junctions: [],
  label: (_id, [x, y]) => ({ x, y: y - 3, anchor: 'middle' }),
  factLabel: ([x, y]) => x < 180 ? { x: x + 26, y: y - 3, anchor: 'start' } : { x: x - 26, y: y - 3, anchor: 'end' },
};

const TITLES: Record<Decision | 'publish', string> = {
  venue: 'Venue', schedule: 'Schedule', allocation: 'Gift allocation', fulfilment: 'Fulfilment', budget: 'Budget', publish: 'Published',
};

function useWide() {
  const query = '(min-width: 820px)';
  const [wide, setWide] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const list = matchMedia(query);
    const change = () => setWide(list.matches);
    list.addEventListener('change', change);
    return () => list.removeEventListener('change', change);
  }, []);
  return wide;
}

export default function Circuit() {
  const [scenario, setScenario] = useState<Scenario>(SCENARIOS[0]);
  const [refused, setRefused] = useState(false);
  const [focus, setFocus] = useState<Decision | 'publish' | null>(null);
  const wide = useWide();
  const layout = wide ? WIDE : TALL;
  const big = wide ? 'text-[17px]' : 'text-[13px]';
  const small = wide ? 'text-[14px]' : 'text-[11px]';
  const [w, h] = layout.size;
  const fact = layout.inside ? 36 : 48;
  const lit = new Set<string>(refused ? [] : scenario.rerun);
  // Restart the current animation whenever the disruption changes.
  const run = `${scenario.id}-${refused}`;

  function choose(next: Scenario) { setScenario(next); setRefused(false); }
  const dimmed = (ends: string[]) => focus !== null && !ends.includes(focus);

  return <div className="border-y border-rule">
    <div className="grid lg:grid-cols-[minmax(0,1fr)_22rem]">
      <figure className="relative m-0 px-4 py-6 sm:px-8 lg:border-r lg:border-rule">
        <svg viewBox={`0 0 ${layout.box[0]} ${layout.box[1]}`} className="mx-auto block h-auto w-full max-w-[1200px] font-sans"
          role="img" aria-labelledby="circuit-title circuit-desc">
          <title id="circuit-title">{`Plan wiring for ${scenario.label.toLowerCase()}`}</title>
          <desc id="circuit-desc">{refused ? `The follow-up change was refused. No decision reran and the last published plan stays live.`
            : `${scenario.fact.name} changed. Rerun: ${scenario.rerun.join(', ')}. Kept as published: ${scenario.kept.join(', ')}.`}</desc>

          <path key={`fact-${run}`} d={layout.factWire[scenario.id]} fill="none" strokeWidth={3}
            className={`wire stroke-ember ${refused ? '' : 'wire-live'}`} strokeDasharray={refused ? '6 6' : undefined} />
          {layout.wires.map((wire) => {
            const live = lit.has(wire.from) && (wire.to === 'publish' || lit.has(wire.to));
            return <path key={`${wire.id}-${run}`} d={wire.d} fill="none" strokeWidth={3}
              className={`wire ${live ? 'stroke-forest wire-live' : 'stroke-wire'}`}
              style={{ animationDelay: live ? `${wire.to === 'publish' ? 520 : 260}ms` : undefined,
                opacity: dimmed([wire.from, wire.to]) ? 0.18 : 1 }} />;
          })}

          {layout.junctions.map(({ at: [x, y], wires }) => {
            const live = layout.wires.some((wire) => wires.includes(wire.id) && lit.has(wire.from) && (wire.to === 'publish' || lit.has(wire.to)));
            return <rect key={`${x}-${y}`} x={x - 5} y={y - 5} width={10} height={10} className={`node ${live ? 'fill-forest' : 'fill-wire'}`} />;
          })}

          {(() => {
            const [x, y] = layout.facts[scenario.id];
            const text = layout.factLabel([x, y]);
            return <g>
              <rect x={x - fact / 2} y={y - fact / 2} width={fact} height={fact} className="node fill-ember" />
              <text x={text.x} y={text.y} textAnchor={text.anchor} className={`caps fill-flame ${big} font-semibold`}>
                {scenario.fact.name}
              </text>
              <text x={text.x} y={text.y + (wide ? 22 : 18)} textAnchor={text.anchor} className={`caps ${small} fill-dim`}>
                {refused ? 'second change' : 'changed'}
              </text>
            </g>;
          })()}

          {[...DECISIONS, 'publish' as const].map((id) => {
            const [x, y] = layout.nodes[id];
            const on = id === 'publish' ? !refused : lit.has(id);
            const text = layout.label(id, [x, y]);
            const state = id === 'publish' ? (refused ? 'refused' : 'new revision') : on ? 'rerun' : 'kept';
            return <g key={id} onPointerEnter={() => setFocus(id)} onPointerLeave={() => setFocus(null)}
              style={{ opacity: focus && focus !== id && dimmed([id]) ? 0.45 : 1 }} className="transition-opacity duration-300">
              <rect x={x - w / 2} y={y - h / 2} width={w} height={h} strokeWidth={2}
                className={`node ${on ? (layout.inside ? 'fill-leaf stroke-leaf' : 'fill-forest stroke-forest') : 'fill-coal stroke-dim'} ${id === 'publish' && refused ? 'stroke-ember' : ''}`} />
              {id === 'publish' && !layout.inside && <path d={`M${x - 10} ${y}h20M${x} ${y - 10}v20`} strokeWidth={2}
                className={refused ? 'stroke-ember' : 'stroke-ivory'} transform={refused ? `rotate(45 ${x} ${y})` : undefined} />}
              <text x={text.x} y={text.y} textAnchor={text.anchor} className={`caps ${on && layout.inside ? 'fill-coal' : 'fill-ivory'} ${big} font-semibold`}>{TITLES[id]}</text>
              <text x={text.x} y={text.y + (wide ? 22 : 18)} textAnchor={text.anchor}
                className={`caps ${small} ${on && layout.inside ? 'fill-coal' : on && id !== 'publish' ? 'fill-leaf' : id === 'publish' && refused ? 'fill-flame' : 'fill-dim'}`}>{state}</text>
            </g>;
          })}
        </svg>
      </figure>

      <div className="flex flex-col gap-6 border-t border-rule px-5 py-7 sm:px-8 lg:border-t-0" aria-live="polite">
        <div>
          <p className="caps mb-2 text-[13px] text-dim">{refused ? 'Second change' : 'Changed fact'}</p>
          {refused ? <p className="text-[15px] text-ivory">{scenario.next.label}</p> : <>
            <p className="font-mono text-sm text-ivory">{scenario.fact.name}</p>
            <p className="font-mono text-sm text-ivory">{scenario.fact.from}<br />→ {scenario.fact.to}</p>
            <p className="text-sm text-dim">Source: {scenario.fact.source}</p>
          </>}
        </div>
        {refused ? <div>
          <p className="caps mb-2 text-[13px] text-flame">Refused before publication</p>
          <p className="text-[15px] leading-relaxed text-ivory">{scenario.next.reason}</p>
          <p className="mt-3 text-[15px] text-stone">Nothing reran and the previous revision stays published.</p>
        </div> : <div>
          <dl className="grid grid-cols-[6.5rem_1fr] gap-y-2 text-[15px]">
            <dt className="caps text-[13px] leading-6 text-leaf">Rerun · {scenario.rerun.length}</dt>
            <dd className="m-0">{scenario.rerun.map((id) => TITLES[id]).join(', ')}</dd>
            <dt className="caps text-[13px] leading-6 text-dim">Kept · {scenario.kept.length}</dt>
            <dd className="m-0 text-stone">{scenario.kept.map((id) => TITLES[id]).join(', ')}</dd>
            <dt className="caps text-[13px] leading-6 text-dim">Full rerun</dt>
            <dd className="m-0 text-stone">{DECISIONS.length} tasks, same result</dd>
          </dl>
          <p className="mt-4 text-[15px] leading-relaxed text-ivory">{scenario.outcome}</p>
        </div>}
      </div>
    </div>

    <div className="flex flex-col gap-4 border-t border-rule px-5 py-5 sm:px-8 lg:flex-row lg:items-center lg:justify-between">
      <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0 sm:flex-row sm:flex-wrap">
        <legend className="caps mb-3 text-[13px] text-dim">Try a disruption</legend>
        {SCENARIOS.map((item) => <button key={item.id} type="button" aria-pressed={item.id === scenario.id}
          onClick={() => choose(item)}
          className={`caps -mb-px min-h-11 border px-4 py-2.5 text-left text-[13px] font-semibold transition-colors duration-200 sm:-mr-px ${
            item.id === scenario.id ? 'relative z-10 border-ivory bg-ivory text-coal' : 'border-wire text-ivory hover:border-ivory'}`}>
          {item.label}
        </button>)}
      </fieldset>
      <button type="button" onClick={() => setRefused((value) => !value)} className="btn-line w-full sm:w-auto sm:self-start lg:self-end">
        {refused ? 'Back to the repaired plan' : 'Apply the next disruption'}
      </button>
    </div>
  </div>;
}
