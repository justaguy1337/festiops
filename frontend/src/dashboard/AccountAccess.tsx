import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import Mark from '../Mark';
import { identity, leaveWorkspace, signIn, signUp, tryDemo } from '../session';
import type { WorkspaceIdentity } from '../session';
import { Field } from './ui';

export default function AccountAccess({ children }: {
  children: (user: WorkspaceIdentity, leave: () => void, markTrialUsed: () => void) => ReactNode;
}) {
  const [user, setUser] = useState<WorkspaceIdentity | null>();
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function load() {
    setError('');
    try { setUser(await identity()); }
    catch (failure) { setUser(null); setError(failure instanceof Error ? failure.message : 'Could not restore your session.'); }
  }

  useEffect(() => {
    // Email confirmation returns to the dashboard. Require explicit password sign-in.
    const fragment = new URLSearchParams(location.hash.slice(1));
    if (fragment.has('access_token') || fragment.has('error')) {
      history.replaceState(history.state, '', location.pathname + location.search);
      if (!fragment.has('error')) setMessage('Email confirmed. Sign in with your email and password.');
      else setError('Email confirmation failed or expired. Please try again.');
    }
    void load();
    const onStorage = (event: StorageEvent) => {
      if (!event.key?.startsWith('festiops-session:')) return;
      const prior = event.oldValue ? JSON.parse(event.oldValue) : null;
      const next = event.newValue ? JSON.parse(event.newValue) : null;
      if (prior?.userId !== next?.userId || !prior || !next) void load();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  async function perform(action: () => Promise<void>) {
    setBusy(true); setError(''); setMessage('');
    try { await action(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Authentication failed.'); }
    finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get('email')).trim();
    const password = String(fields.get('password'));
    void perform(async () => {
      if (register && !await signUp(email, password)) {
        setRegister(false);
        setMessage('Check your email to confirm your account, then sign in here.');
        return;
      }
      if (!register) await signIn(email, password);
      await load();
    });
  }

  function leave() {
    if (user?.mode !== 'supabase') return;
    void perform(async () => {
      try { await leaveWorkspace(user.guest); }
      finally { setUser(null); setRegister(false); }
    });
  }

  if (user) return children(user, leave, () => setUser(current => current?.mode === 'supabase'
    ? { ...current, demo_used: true } : current));

  return <main className="mx-auto min-h-screen max-w-[480px] px-6 py-12 sm:py-20">
    <a href="/" className="caps inline-flex items-center gap-3 text-[15px] font-semibold tracking-[0.3em] text-ivory no-underline"><Mark />FestiOps</a>
    <h1 className="mt-8 mb-2 text-3xl font-semibold text-ivory">{register ? 'Create your account' : 'Sign in to FestiOps'}</h1>
    <p className="mt-0 text-stone">{register ? 'Keep your events and recovery history in your own account.' : 'Access your event workspace from any device.'}</p>
    {user === undefined ? <p role="status">Checking your workspace…</p> : <>
      <form className="mt-8 grid gap-5" onSubmit={submit}>
        <Field label="Email address"><input className="field" name="email" type="email" autoComplete="email" required /></Field>
        <Field label="Password"><input className="field" name="password" type="password" minLength={register ? 8 : undefined} autoComplete={register ? 'new-password' : 'current-password'} required /></Field>
        <button type="submit" className="btn-solid" disabled={busy}>{register ? 'Create account' : 'Sign in'}</button>
      </form>
      <button type="button" className="btn-line mt-4" disabled={busy} onClick={() => { setRegister(!register); setError(''); setMessage(''); }}>
        {register ? 'Already have an account? Sign in' : 'Create an account'}
      </button>
      <div className="mt-8 border-t border-rule pt-6">
        <button type="button" className="btn-line w-full" disabled={busy} onClick={() => void perform(async () => { await tryDemo(); await load(); })}>Try demo without an account</button>
        <p className="mb-0 text-sm text-stone">One guest event with recovery scenarios. Your demo is remembered separately from your account in this browser.</p>
      </div>
      {busy && <p role="status">Please wait…</p>}
      {message && <p role="status" className="mt-4 text-leaf">{message}</p>}
      {error && <p role="alert" className="mt-4 border-l-2 border-ember pl-3 text-ivory">{error}</p>}
    </>}
  </main>;
}
