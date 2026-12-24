# Deployment

Only platform for the app: **Vercel**. Backend services: **Supabase**. No other hosts.

## Environment variables
| Name | Scope | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | client+server | public |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | client+server | public, protected by RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | **server only** | required from M2 (`/api/ingest`); mark as Sensitive in Vercel; never prefix `NEXT_PUBLIC_`, never commit. Without it ingest answers 500 |
Real values go in `.env.local` (git-ignored) and Vercel project settings.

## Setup
1. Supabase: enable anonymous sign-ins; run `supabase/migrations/*.sql` (SQL Editor or CLI).
2. Vercel: import the GitHub repo (framework Next.js, root `./`, production branch `main`).
3. Set both `NEXT_PUBLIC_*` variables **before the first build**: they are inlined into the bundle and the CSP is derived from the URL at build time. Changing them requires a redeploy.
4. Supabase → Authentication → URL Configuration: set Site URL to the Vercel domain, and add `<domain>/auth/callback` and `http://localhost:3000/auth/callback` to Redirect URLs. Create the owner account under Authentication → Users (the login form never creates accounts).
5. Verify: public URL in a private window, "Live" status and WSS in DevTools, two sessions isolated, security headers.

## Test project
Integration tests create and delete users and rows, so they use a second Supabase project, never production:
1. Create the project, enable anonymous sign-ins, and run all `supabase/migrations/*.sql` in order.
2. Put its URL, anon key and service-role key in `.env.test.local` (git-ignored), with the same variable names as above.

Tests read only that file, not `.env.local` or the shell. Without it the integration tests are skipped with a warning; a partial file or the production host stops the run. Apply every new migration to the test project first, then to production.

## Free-plan limits (checked 2026-12-19 against official pages)
| Service | Limit | Source |
|---|---|---|
| Vercel Hobby | functions 300 s default and max; crons once per day at most | vercel.com/docs/functions/limitations, /docs/cron-jobs/usage-and-pricing |
| Vercel Hobby | non-commercial personal use only (seen in search results of the fair-use guidelines on 2026-12-18; a direct fetch did not find the sentence — confirm) | vercel.com/docs/limits/fair-use-guidelines |
| Supabase Free | 500 MB DB per project; 5 GB egress; 50,000 MAU; project paused after 1 week of inactivity | supabase.com/pricing |
| Supabase Realtime | 200 concurrent connections; 100 messages/s; 2 M messages/month | supabase.com/pricing, /docs/guides/realtime/limits |
| Supabase Auth | anonymous sign-ins limited to 30/hour per IP (configurable) | supabase.com/docs/guides/auth/auth-anonymous |

## Agent tokens
Created locally, never over HTTP: `npm run agent-token -- create --owner <user-uuid> --name <name>` (loads `.env.local`; the token is printed once). In PowerShell use `npm.cmd` instead of `npm`, which drops the `--` and with it the flags. `rotate <agent-id>` issues a new token for the same agent and invalidates the old one at once. `revoke <agent-id>` takes effect on the next request. The CLI needs the same service-role key and is not deployed.

## Operations
- Paused project: restore from the Supabase dashboard. Keep-alive is manual for now.
- Anonymous users accumulate and are not cleaned automatically; delete old ones from the dashboard. Automate and consider CAPTCHA in M6.
