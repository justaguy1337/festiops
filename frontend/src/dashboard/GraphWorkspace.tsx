import { useEffect, useState } from 'react';
import { Background, Controls, MarkerType, Position, ReactFlow } from '@xyflow/react';
import type { Edge, Node } from '@xyflow/react';
import { label, request } from '../api';
import type { Registry } from '../api';
import { ContractDetails } from './ContractDetails';
import { Empty, Field } from './ui';
import type { WorkspaceProps } from './useEventData';
import '@xyflow/react/dist/style.css';

type View = 'tasks' | 'catalog' | 'agents';
type Item = { id: string; name: string; column: number; row: number; state: string; affected: boolean; mono?: boolean };
type Link = { id: string; source: string; target: string; kind?: string };

const VIEWS: [View, string][] = [['tasks', 'Tasks'], ['catalog', 'Catalog'], ['agents', 'Agents']];
const pressed = 'aria-pressed:border-ivory aria-pressed:bg-ivory aria-pressed:text-coal';
const markerEnd = { type: MarkerType.ArrowClosed };

/** Places ids in columns, one row per position, so a whole column reads as one batch or tier. */
function columns(groups: string[][], item: (id: string) => Omit<Item, 'id' | 'column' | 'row'>): Item[] {
  return groups.flatMap((group, column) => group.map((id, row) => ({ id, column, row, ...item(id) })));
}

/** The task, catalog and agent graphs with search, a node list and an inspector. */
export function GraphWorkspace({ data, error }: WorkspaceProps) {
  const { graph, plan, run, history } = data;
  const [view, setView] = useState<View>('tasks');
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [relation, setRelation] = useState('');
  const [registry, setRegistry] = useState<Registry>();
  const [registryError, setRegistryError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    request<Registry>('/registry', { signal: controller.signal }).then(setRegistry)
      .catch((failure: Error) => { if (!controller.signal.aborted) setRegistryError(failure.message); });
    return () => controller.abort();
  }, []);

  const affected = new Set([...run?.trace?.executed ?? [], ...run?.trace?.revalidated ?? []]);
  const running = run?.status === 'pending' || run?.status === 'running';
  const taskState = (id: string) => running && run.dispatched_tasks.includes(id) ? 'state-executing'
    : run?.status === 'failed' && run.timed_out_task === id ? 'state-failed'
      : plan.stale.includes(id) ? 'state-review'
        : plan.decisions[id] ? 'state-valid' : 'state-superseded';
  const latest = history.runs[0];
  const changedEntity = (latest?.trigger ?? '').match(/catalog\/([\w-]+)/)?.[1];

  let items: Item[] = [];
  let links: Link[] = [];
  if (view === 'tasks') {
    items = columns(graph.batches, (id) => ({ name: label(id), state: taskState(id), affected: affected.has(id) }));
    links = graph.tasks.flatMap((task) => task.depends_on.map((upstream) =>
      ({ id: `${upstream}->${task.id}`, source: upstream, target: task.id })));
  } else if (view === 'catalog') {
    const sources = [...new Set(graph.relations.map((edge) => edge.source))];
    const targets = [...new Set(graph.relations.map((edge) => edge.target))].filter((id) => !sources.includes(id));
    items = columns([sources, targets], (id) => ({ name: label(id), state: 'state-domain', affected: id === changedEntity }));
    links = graph.relations.filter((edge) => !relation || edge.kind === relation).map(({ source, target, kind }) =>
      ({ id: `${source}/${kind}/${target}`, source, target, kind }));
  } else if (registry) {
    const capabilities = [...new Set([...registry.agents.flatMap((agent) => agent.capabilities),
      ...registry.tasks.map((task) => task.capability)])];
    items = [
      ...columns([registry.agents.map((agent) => agent.id)], (id) => ({ name: label(id), state: 'state-domain',
        affected: registry.agents.some((agent) => agent.id === id && agent.tasks.some((task) => affected.has(task))) }))
        .map((item) => ({ ...item, id: `agent:${item.id}` })),
      ...columns([[], capabilities], (id) => ({ name: id, state: 'state-domain', affected: false, mono: true }))
        .map((item) => ({ ...item, id: `capability:${item.id}` })),
      // Tasks follow their capability's row so each capability wire runs straight across.
      ...columns([[], [], [...registry.tasks].sort((a, b) => capabilities.indexOf(a.capability) - capabilities.indexOf(b.capability))
        .map((task) => task.id)], (id) =>
        ({ name: label(id), state: taskState(id), affected: false })),
    ];
    links = [
      ...registry.agents.flatMap((agent) => agent.capabilities.map((capability) =>
        ({ id: `agent:${agent.id}->capability:${capability}`, source: `agent:${agent.id}`, target: `capability:${capability}` }))),
      ...registry.tasks.map((task) =>
        ({ id: `capability:${task.capability}->${task.id}`, source: `capability:${task.capability}`, target: task.id })),
    ];
  }

  const needle = query.trim().toLowerCase();
  const matches = (item: Item) => item.name.toLowerCase().includes(needle);
  const visible = items.filter(matches);
  const nodes: Node[] = items.map((item) => ({
    id: item.id, data: { label: item.name }, position: { x: item.column * 240, y: item.row * 96 },
    sourcePosition: Position.Right, targetPosition: Position.Left, hidden: !matches(item), selected: item.id === selected,
    className: `${item.state}${item.mono ? ' font-mono' : ''}`,
    domAttributes: item.affected ? { 'data-affected': 'true' } as Node['domAttributes'] : undefined,
  }));
  const edges: Edge[] = links.map((link) => ({
    ...link, type: link.kind ? 'straight' : 'step', markerEnd, ...(link.kind ? { label: label(link.kind.toLowerCase()) } : {}),
  }));
  const kinds = [...new Set(graph.relations.map((edge) => edge.kind))];
  const chosen = items.find((item) => item.id === selected);
  const isTask = view !== 'catalog' && graph.tasks.some((task) => task.id === selected);

  return <div className="grid min-w-0 grid-cols-1 gap-6">
    {error && <p role="alert" className="m-0 border-l-2 border-ember pl-3 text-ivory">{error}</p>}
    <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
      <div role="group" aria-label="Graph view" className="flex gap-2">
        {VIEWS.map(([id, title]) => <button key={id} type="button" className={`tab ${pressed}`} aria-pressed={view === id}
          onClick={() => { setView(id); setSelected(null); setRelation(''); }}>{title}</button>)}
      </div>
      <div className="w-full sm:w-64"><Field label="Find node">
        <input className="field" type="search" value={query} onChange={(change) => setQuery(change.target.value)} />
      </Field></div>
      {view === 'catalog' && <div className="w-full sm:w-56"><Field label="Relation">
        <select className="field" value={relation} onChange={(change) => setRelation(change.target.value)}>
          <option value="">All</option>
          {kinds.map((kind) => <option key={kind} value={kind}>{label(kind.toLowerCase())}</option>)}
        </select>
      </Field></div>}
    </div>

    <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[13rem_minmax(0,1fr)_18rem]">
      {view === 'agents' && !registry ? <p role={registryError ? 'alert' : 'status'}
        className={`m-0 lg:col-span-2 ${registryError ? 'border-l-2 border-ember pl-3 text-ivory' : 'text-stone'}`}>
        {registryError ? `Agent registry unavailable: ${registryError}` : 'Loading agent registry…'}</p>
        : items.length === 0 ? <div className="lg:col-span-2"><Empty>No nodes in this view yet.</Empty></div>
        : visible.length === 0 ? <p role="status" className="m-0 border border-rule px-5 py-6 text-stone lg:col-span-2">
          No node matches "{query.trim()}". Clear the search to show every node.</p>
          : <>
            <ul aria-label="Nodes" className="m-0 grid list-none content-start gap-1 p-0">
              {visible.map((item) => <li key={item.id}><button type="button" aria-pressed={item.id === selected}
                data-affected={item.affected || undefined} onClick={() => setSelected(item.id)}
                className={`flex min-h-11 w-full cursor-pointer items-center border border-l-[3px] border-rule border-l-transparent bg-transparent px-3 text-left text-ivory hover:border-ivory data-affected:border-l-leaf ${pressed} ${item.mono ? 'font-mono text-[13px]' : 'text-[15px]'}`}>
                {item.name}</button></li>)}
            </ul>
            <div className="h-[26rem] min-w-0 border border-rule sm:h-[32rem]">
              <ReactFlow key={view} nodes={nodes} edges={edges} fitView minZoom={0.25} nodesDraggable={false}
                nodesConnectable={false} colorMode="dark" onNodeClick={(_, node) => setSelected(node.id)}>
                <Background gap={24} /><Controls showInteractive={false} />
              </ReactFlow>
            </div>
          </>}
      <section aria-label="Inspector" className="min-w-0 border-t border-rule pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
        {chosen ? <>
          <h3 className={`m-0 mb-3 text-lg font-medium [overflow-wrap:anywhere] ${chosen.mono ? 'font-mono' : ''}`}>{chosen.name}</h3>
          {isTask ? <ContractDetails task={chosen.id} plan={plan} /> : <ul className="m-0 list-none p-0">
            {links.filter((link) => [link.source, link.target].includes(chosen.id)).map((link) =>
              <li key={link.id} className="border-b border-rule py-1.5 text-stone">
                {items.find((item) => item.id === link.source)?.name} → {items.find((item) => item.id === link.target)?.name}
                {link.kind && ` · ${label(link.kind.toLowerCase())}`}</li>)}
          </ul>}
        </> : <p className="m-0 text-stone">Select a node to see its contract versions or relations.</p>}
      </section>
    </div>
  </div>;
}
