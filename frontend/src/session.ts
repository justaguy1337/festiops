export type WorkspaceIdentity = { mode: 'local' } | {
  mode: 'supabase'; id: string; guest: boolean; email: string | null; demo_used: boolean;
};
type HostedConfig = { mode: 'supabase'; url: string; key: string };
type AuthConfig = { mode: 'local' } | HostedConfig;
type Session = { access_token: string; refresh_token: string; expires_at: number; guest?: boolean; userId?: string };

let configRequest: Promise<AuthConfig> | undefined;
let sessionRequest: Promise<string | undefined> | undefined;
const activeKey = (config: HostedConfig) => `festiops-session:${config.url}`;
const guestKey = (config: HostedConfig) => `festiops-guest:${config.url}`;

export function configuration(): Promise<AuthConfig> {
  if (!configRequest) {
    configRequest = fetch('/api/auth/config', { cache: 'no-store' }).then(async (response) => {
      if (!response.ok) throw new Error('Workspace authentication configuration is unavailable.');
      return response.json() as Promise<AuthConfig>;
    }).catch((error) => { configRequest = undefined; throw error; });
  }
  return configRequest;
}

function stored(key: string): Session | undefined {
  const raw = localStorage.getItem(key);
  if (!raw) return undefined;
  try { return JSON.parse(raw) as Session; } catch { return undefined; }
}

function save(config: HostedConfig, session: Session) {
  localStorage.setItem(activeKey(config), JSON.stringify(session));
  if (session.guest) localStorage.setItem(guestKey(config), JSON.stringify(session));
}

async function hosted(): Promise<HostedConfig> {
  const config = await configuration();
  if (config.mode !== 'supabase') throw new Error('Authentication is unavailable in local mode.');
  return config;
}

async function authRequest(config: HostedConfig, path: string, body: object, token?: string) {
  const response = await fetch(`${config.url}/auth/v1${path}`, {
    method: 'POST',
    headers: { apikey: config.key, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.msg || result.message || result.error_description || 'Authentication failed. Please try again.');
  return result;
}

function tokenSession(result: any, previous?: Session): Session {
  const next: Session = {
    access_token: result.access_token, refresh_token: result.refresh_token,
    expires_at: result.expires_at ?? Date.now() / 1000 + result.expires_in,
    guest: result.user?.is_anonymous ?? previous?.guest, userId: result.user?.id ?? previous?.userId,
  };
  if (!next.access_token || !next.refresh_token || !Number.isFinite(next.expires_at)) {
    throw new Error('Workspace authentication returned an invalid session.');
  }
  return next;
}

async function withLock<T>(config: HostedConfig, action: () => Promise<T>): Promise<T> {
  return navigator.locks ? await navigator.locks.request(activeKey(config), action) : await action();
}

async function refresh(config: HostedConfig, session: Session, rejectedToken?: string) {
  if (session.expires_at > Date.now() / 1000 + 30 && session.access_token !== rejectedToken) return session;
  const result = await authRequest(config, '/token?grant_type=refresh_token', { refresh_token: session.refresh_token });
  return tokenSession(result, session);
}

export async function workspaceToken(rejectedToken?: string): Promise<string | undefined> {
  const config = await configuration();
  if (config.mode === 'local') return undefined;
  if (!sessionRequest) {
    sessionRequest = withLock(config, async () => {
      const session = stored(activeKey(config));
      if (!session) throw new Error('Sign in or try the demo to continue.');
      const next = await refresh(config, session, rejectedToken);
      if (next !== session) save(config, next);
      return next.access_token;
    }).finally(() => { sessionRequest = undefined; });
  }
  return sessionRequest;
}

export async function identity(): Promise<WorkspaceIdentity | null> {
  const config = await configuration();
  if (config.mode === 'local') return { mode: 'local' };
  if (!stored(activeKey(config))) return null;
  let token = await workspaceToken();
  const get = () => fetch('/api/auth/session', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
  let response = await get();
  if (response.status === 401) { token = await workspaceToken(token); response = await get(); }
  if (!response.ok) throw new Error('Could not verify your workspace session.');
  const user = await response.json() as WorkspaceIdentity;
  if (user.mode !== 'supabase') throw new Error('Unexpected workspace identity.');
  const session = stored(activeKey(config));
  if (session && session.access_token === token) save(config, { ...session, guest: user.guest, userId: user.id });
  return user;
}

export async function tryDemo() {
  const config = await hosted();
  await withLock(config, async () => {
    const active = stored(activeKey(config));
    const guest = active?.guest ? active : stored(guestKey(config));
    if (guest) {
      save(config, await refresh(config, guest));
      return;
    }
    const result = await authRequest(config, '/signup', { data: {} });
    save(config, { ...tokenSession(result), guest: true });
  });
}

export async function signIn(email: string, password: string) {
  const config = await hosted();
  await withLock(config, async () => {
    const result = await authRequest(config, '/token?grant_type=password', { email, password });
    save(config, { ...tokenSession(result), guest: false });
  });
}

export async function signUp(email: string, password: string): Promise<boolean> {
  const config = await hosted();
  return withLock(config, async () => {
    const redirect = encodeURIComponent(`${location.origin}/demo`);
    const result = await authRequest(config, `/signup?redirect_to=${redirect}`, { email, password });
    if (!result.access_token) return false;
    save(config, { ...tokenSession(result), guest: false });
    return true;
  });
}

export async function leaveWorkspace(guest: boolean) {
  const config = await hosted();
  await withLock(config, async () => {
    const current = stored(activeKey(config));
    if (!current) return;
    if (guest) localStorage.setItem(guestKey(config), JSON.stringify({ ...current, guest: true }));
    else {
      // Revoke the authenticated session; clear local credentials even if the network is unavailable.
      try { await authRequest(config, '/logout?scope=local', {}, current.access_token); }
      finally { localStorage.removeItem(activeKey(config)); }
    }
    localStorage.removeItem(activeKey(config));
  });
}
