import { label } from '../api';
import type { Contract, Decision, Plan } from '../api';

const heading = 'caps m-0 mt-4 text-[13px] font-semibold text-stone';
const row = 'flex justify-between gap-3 border-b border-rule py-1.5';

/** The published decision's contract for one task, or a note that none exists yet. */
export function ContractDetails({ task, plan }: { task: string; plan: Plan }) {
  const decision = plan.decisions[task];
  if (!decision) return <p className="m-0 text-stone">No decision has been published for this task.</p>;
  return <ContractVersions contract={decision.contract} decision={decision} />;
}

/** The fact and upstream decision versions a contract was validated against. */
export function ContractVersions({ contract, decision }: { contract: Contract; decision: Decision | null }) {
  return <div>
    <p className="m-0 text-stone">{label(contract.agent_id)} · {decision
      ? <span className="font-mono text-[13px]">Decision v{decision.version} · Contract v{decision.contract_revision}</span>
      : 'Decision version unavailable'}</p>
    <h4 className={heading}>Fact versions</h4>
    <ul className="m-0 mt-1 list-none p-0">{contract.fact_versions.map(([key, version]) =>
      <li key={key} className={row}><span className="font-mono text-[13px] [overflow-wrap:anywhere]">{key}</span> <span className="font-mono text-[13px] text-leaf">v{version}</span></li>)}</ul>
    {contract.decision_versions.length > 0 && <>
      <h4 className={heading}>Upstream decisions</h4>
      <ul className="m-0 mt-1 list-none p-0">{contract.decision_versions.map(([key, version]) =>
        <li key={key} className={row}>{label(key)} <span className="font-mono text-[13px] text-leaf">v{version}</span></li>)}</ul>
    </>}
  </div>;
}
