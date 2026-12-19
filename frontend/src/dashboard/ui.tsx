import { cloneElement, Component, useId } from 'react';
import type { ReactElement, ReactNode } from 'react';

/** A label above one control, with optional hint and error text wired to it by `aria-describedby`. */
export function Field({ label, hint, error, children }: {
  label: string; hint?: ReactNode; error?: string;
  children: ReactElement<{ id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }>;
}) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return <div className="grid gap-1.5">
    <label htmlFor={id} className="caps text-[13px] font-semibold text-stone">{label}</label>
    {cloneElement(children, { id, 'aria-describedby': described, ...(error ? { 'aria-invalid': true } : {}) })}
    {hint && <p id={`${id}-hint`} className="m-0 text-sm text-dim">{hint}</p>}
    {error && <p id={`${id}-error`} className="m-0 border-l-2 border-ember pl-3 text-sm text-ivory">{error}</p>}
  </div>;
}

/** A ruled section with a caps heading and an optional intro. */
export function Rule({ title, intro, children, className = '' }: {
  title: string; intro?: ReactNode; children?: ReactNode; className?: string;
}) {
  const id = useId();
  return <section aria-labelledby={id} className={`border-t border-rule pt-6 ${className}`}>
    <h2 id={id} className="caps-head m-0 text-lg font-medium">{title}</h2>
    {intro && <div className="mt-2 max-w-[60ch] text-ivory">{intro}</div>}
    {children && <div className="mt-5">{children}</div>}
  </section>;
}

/** The job status live region; a connection error shows beside it as an alert with a retry action. */
export function StatusLine({ children, error, retry }: { children: ReactNode; error?: string; retry?: () => void }) {
  return <div className="flex min-h-11 min-w-0 flex-wrap items-center gap-3 text-sm">
    <p role="status" aria-label="Job status" className="m-0 font-mono text-[13px] text-stone">{children}</p>
    {error && <p role="alert" className="m-0 flex flex-wrap items-center gap-3 border-l-2 border-ember pl-3 text-ivory">
      <span>Connection lost: {error}</span>
      {retry && <button type="button" className="btn-line" onClick={retry}>Retry connection</button>}
    </p>}
  </div>;
}

/** An empty-state sentence with an optional action. */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-4 text-stone">
    <p className="m-0">{children}</p>
    {action}
  </div>;
}

/** Keeps a crash inside one workspace from blanking the page; the header and tabs stay usable. */
export class WorkspaceBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    return <div role="alert" className="flex flex-wrap items-center gap-4 border-l-2 border-ember pl-3 text-ivory">
      <p className="m-0">This workspace stopped: {String((error as Error | undefined)?.message ?? error)}</p>
      <button type="button" className="btn-line" onClick={() => location.reload()}>Reload</button>
    </div>;
  }
}
