# Hosted anonymous workspaces

FestiOps supports SQLite for offline development and PostgreSQL for hosting. Hosted visitors can register or sign in with email and password, or explicitly choose the guest demo. The API verifies Supabase access tokens for every protected request. Registered workspaces are accessible after login from other devices. The guest demo is remembered in browser storage and permits one event per anonymous identity, including its initial plan and disruption repairs. Deleting the event does not reset the trial. Guest and account workspaces remain separate. Clearing browser storage can create a new anonymous identity.

## Supabase setup

1. Create a project on the Supabase Free plan. Copy the project URL and the `sb_publishable_...` API key from the project settings.
2. In Authentication > Sign In / Providers, enable Email and Anonymous sign-ins. For public email confirmation, configure your own SMTP provider in Authentication > Emails > SMTP Settings. Supabase's default email sender is limited to project team members and two emails per hour. For a short synthetic hackathon demo without SMTP, you may explicitly disable Confirm email; this permits password accounts without verifying email ownership. Keep confirmation enabled for a real public service and use SMTP.
3. Under Authentication > URL Configuration, set Site URL to `https://festiops.vercel.app` and add `https://festiops.vercel.app/demo` as an allowed redirect URL. When confirmation is enabled, the visitor confirms their email and then signs in using their password. No additional Railway or Vercel secrets are needed for email signup. For a public deployment, configure anonymous sign-in rate limits and monitor usage. The demo currently does not integrate CAPTCHA.
4. Click Connect and select the **Session pooler** connection string. Insert your database password (URL-encoded if it contains special characters). Use the pooler on port 5432 with `sslmode=require`.
5. Leave the existing `public` schema untouched. The API creates its own `festiops` schema and tables on startup. RLS is enabled on its tables; the server database role owns them and applies the existing event-owner and run-owner checks. Browser clients never receive a database connection string.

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

Open the deployment in two independent browser profiles. Verify the registration and sign-in screen, select Try demo in both, create an event in one and confirm the other has no events. Confirm a second guest event is refused and a registered account can create multiple events. Publish a plan, report mug stock loss, compare the revisions, and refresh the first browser to check session persistence. The backend returns 401 when a protected endpoint has no valid bearer token and 404 when a different user requests an event or run they do not own.

Supabase and Railway free tiers have resource and inactivity limits. Retain the free plans and avoid paid add-ons. The continuously polling worker uses backend resources. No live AWS inference is required.

## Local testing

Run the existing test suite and browser tests normally for SQLite. `tests/test_hosted_workspaces.py` tests authenticated ownership with mocked identity verification. To run its PostgreSQL integration against a disposable database, install `.[postgres,test]` and set `FESTIOPS_TEST_POSTGRES_URL` to the database connection string. The test provisions the `festiops` schema and creates its own synthetic event. Live Supabase authentication still requires the deployed project configuration.
