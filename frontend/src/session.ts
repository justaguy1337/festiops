type AuthConfig = { mode: 'local' } | { mode: 'supabase'; url: string; key: string };
type Session = { access_token: string; refresh_token: string; expires_at: number };

let configRequest: Promise<AuthConfig> | undefined;
let sessionRequest: Promise<string | undefined> | undefined;

function configuration(): Promise<AuthConfig> {
  if (!configRequest) {
    configRequest = fetch('/api/auth/config', { cache: 'no-store' }).then(async (response) => {
      if (!response.ok) throw new Error('Workspace authentication configuration is unavailable.');
      return response.json() as Promise<AuthConfig>;
    }).catch((error) => { configRequest = undefined; throw error; });
  }
  return configRequest;
}

async function authenticate(config: Extract<AuthConfig, { mode: 'supabase' }>, rejectedToken?: string) {
  const storageKey = `festiops-session:${config.url}`;
  const previous = localStorage.getItem(storageKey);
  const session = previous ? JSON.parse(previous) as Session : undefined;
  if (session && session.expires_at > Date.now() / 1000 + 30 && session.access_token !== rejectedToken) {
    return session.access_token;
  }
  const endpoint = session ? '/token?grant_type=refresh_token' : '/signup';
  const response = await fetch(`${config.url}/auth/v1${endpoint}`, {
    method: 'POST',
    headers: { apikey: config.key, 'Content-Type': 'application/json' },
    body: JSON.stringify(session ? { refresh_token: session.refresh_token } : { data: {} }),
  });
  if (!response.ok) {
    throw new Error(session ? 'Could not restore your workspace session. Please try again.' : 'Could not create an anonymous workspace. Please try again.');
  }
  const result = await response.json();
  const next: Session = {
    access_token: result.access_token,
    refresh_token: result.refresh_token,
    expires_at: result.expires_at ?? Date.now() / 1000 + result.expires_in,
  };
  if (!next.access_token || !next.refresh_token || !Number.isFinite(next.expires_at)) {
    throw new Error('Workspace authentication returned an invalid session.');
  }
  localStorage.setItem(storageKey, JSON.stringify(next));
  return next.access_token;
}

export async function workspaceToken(rejectedToken?: string): Promise<string | undefined> {
  const config = await configuration();
  if (config.mode === 'local') return undefined;
  if (!sessionRequest) {
    const action = () => authenticate(config, rejectedToken);
    // Serialise sign-up and token rotation across tabs as well as requests.
    const locked = async () => navigator.locks ? await navigator.locks.request(`festiops-session:${config.url}`, action) : await action();
    sessionRequest = locked()
      .finally(() => { sessionRequest = undefined; });
  }
  return sessionRequest;
}
