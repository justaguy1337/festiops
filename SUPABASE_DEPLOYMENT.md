# Hosted anonymous workspaces

FestiOps supports SQLite for offline development and PostgreSQL for hosting. Every hosted visitor signs in anonymously to Supabase Auth, and the API verifies the access token against Supabase before returning or modifying event data. Local browser storage retains the anonymous session across refreshes. Clearing site data or switching browsers creates a different workspace.

## Supabase setup

1. Create a project on the Supabase Free plan. Copy the project URL and the `sb_publishable_...` API key from the project settings.
2. In Authentication settings, enable anonymous sign-ins. For a public deployment, configure anonymous sign-in rate limits and monitor usage. The demo currently does not integrate CAPTCHA.
3. Click Connect and select the **Session pooler** connection string. Insert your database password (URL-encoded if it contains special characters). Use the pooler on port 5432 with `sslmode=require`.
4. Leave the existing `public` schema untouched. The API creates its own `festiops` schema and tables on startup. RLS is enabled on its tables; the server database role owns them and applies the existing event-owner and run-owner checks. Browser clients never receive a database connection string.

## Railway setup

Set these variables on the single backend service before deploying the updated Dockerfile:

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_...` |
| `FESTIOPS_DATABASE_URL` | Supabase Session pooler PostgreSQL URL |
| `PORT` | `8000` |

Keep the Railway service root at the repository root. The Dockerfile installs the PostgreSQL driver and starts FastAPI and the deterministic worker together. Set the healthcheck path to `/ready`. Railway startup requires the Supabase connection and auth settings, preventing an accidental shared local organiser workspace. The old SQLite volume may be retained for backup; its shared demo events are not assigned to new anonymous identities or migrated automatically.

## Vercel setup

Use the `frontend` directory and Vite preset. Keep the `/api/:path*` rewrite to the Railway backend and the `/demo` rewrite to `/index.html`. No additional Vercel variables are required. The browser obtains the project's public authentication configuration through `/api/auth/config`; the database password is used only by Railway.

Open the deployment in two independent browser profiles. Create an event in one and confirm the other has no events. Publish a plan, report mug stock loss, compare the revisions, and refresh the first browser to check session persistence. The backend returns 401 when a protected endpoint has no valid bearer token and 404 when a different user requests an event or run they do not own.

Supabase and Railway free tiers have resource and inactivity limits. Retain the free plans and avoid paid add-ons. The continuously polling worker uses backend resources. No live AWS inference is required.

## Local testing

Run the existing test suite and browser tests normally for SQLite. `tests/test_hosted_workspaces.py` tests authenticated ownership with mocked identity verification. To run its PostgreSQL integration against a disposable database, install `.[postgres,test]` and set `FESTIOPS_TEST_POSTGRES_URL` to the database connection string. The test provisions the `festiops` schema and creates its own synthetic event. Live Supabase authentication still requires the deployed project configuration.
