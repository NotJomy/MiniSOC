# Deployment

Only platform for the app: **Vercel**. Backend services: **Supabase**. No other hosts.

## Environment variables
| Name | Scope | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | client+server | public |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | client+server | public, protected by RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | **server only** | required from M2 (`/api/ingest`); mark as Sensitive in Vercel; never prefix `NEXT_PUBLIC_`, never commit. Without it ingest answers 500 |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | client+server | public; optional. Turns on the CAPTCHA and its CSP entries at build time |
Real values go in `.env.local` (git-ignored) and Vercel project settings.

## Setup
1. Supabase: enable anonymous sign-ins; run `supabase/migrations/*.sql` (SQL Editor or CLI).
2. Vercel: import the GitHub repo (framework Next.js, root `./`, production branch `main`).
3. Set both `NEXT_PUBLIC_*` variables **before the first build**: they are inlined into the bundle and the CSP is derived from the URL at build time. Changing them requires a redeploy.
4. Supabase → Authentication → URL Configuration: set Site URL to the Vercel domain, and add `<domain>/auth/callback` and `http://localhost:3000/auth/callback` to Redirect URLs. Create the owner account under Authentication → Users (the login form never creates accounts).
5. Verify: public URL in a private window, "Live" status and WSS in DevTools, two sessions isolated, security headers.

## CAPTCHA (Cloudflare Turnstile)
Supabase Auth verifies the token; the secret key exists only in its dashboard. Order matters, or nobody can start a demo session:
1. Cloudflare → Turnstile: widget in *Managed* mode for the production hostname.
2. Vercel: set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (Production) and redeploy. Tokens are now sent, and ignored.
3. Supabase (production) → Authentication → Attack Protection: enable CAPTCHA, provider Turnstile, secret key.

To undo it, go backwards: disable it in Supabase first. Local development against that project needs the site key in `.env.local` and `localhost` among the hostnames of the widget.

`tests/integration/captcha.test.ts` checks what Supabase enforces. In the **test** project, enable CAPTCHA with Cloudflare's public always-pass test secret `1x0000000000000000000000000000000AA`, run `TEST_CAPTCHA=1 npx vitest run tests/integration/captcha.test.ts`, and disable it again: the other integration tests need it off.

## Firewall
Vercel → Firewall → one rate limit rule (Hobby allows one per project): path starts with `/api/`, fixed window of 60 s, 120 requests, key IP, action 429. An agent sends at most 62 requests a minute and an open page about 4.

## Test project
Integration tests create and delete users and rows, so they use a second Supabase project, never production:
1. Create the project, enable anonymous sign-ins, and run all `supabase/migrations/*.sql` in order.
2. Put its URL, anon key and service-role key in `.env.test.local` (git-ignored), with the same variable names as above.

Tests read only that file, not `.env.local` or the shell. Without it the integration tests are skipped with a warning; a partial file or the production host stops the run. Apply every new migration to the test project first, then to production.

`npm run test:e2e` (Playwright, needs Chrome) builds the site with the same variables and drives it in a browser. It replaces the local `.next`, so run `npm run build` again before `npm run start`.

## Free-plan limits (checked 2026-12-19 against official pages)
| Service | Limit | Source |
|---|---|---|
| Vercel Hobby | functions 300 s default and max; crons once per day at most | vercel.com/docs/functions/limitations, /docs/cron-jobs/usage-and-pricing |
| Vercel Hobby | personal or non-commercial use only (Terms of Service, seen in search results on 2026-12-24). A portfolio project without income fits | vercel.com/legal/terms |
| Supabase Free | 500 MB DB per project; 5 GB egress; 50,000 MAU; project paused after 1 week of inactivity | supabase.com/pricing |
| Supabase Realtime | 200 concurrent connections; 100 messages/s; 2 M messages/month | supabase.com/pricing, /docs/guides/realtime/limits |
| Supabase Auth | anonymous sign-ins limited to 30/hour per IP (configurable) | supabase.com/docs/guides/auth/auth-anonymous |

## Agent tokens
Created locally, never over HTTP: `npm run agent-token -- create --owner <user-uuid> --name <name>` (loads `.env.local`; the token is printed once). In PowerShell use `npm.cmd` instead of `npm`, which drops the `--` and with it the flags. `rotate <agent-id>` issues a new token for the same agent and invalidates the old one at once. `revoke <agent-id>` takes effect on the next request. The CLI needs the same service-role key and is not deployed.

## Operations
- Supabase pauses a free project with too little database activity in a week, and warns by email about a week before ([docs](https://supabase.com/docs/guides/platform/free-project-pausing), checked 2026-12-24). A few requests a day usually avoid it, without guarantee. The demo is down while paused: restore it from the dashboard. `.github/workflows/demo-health.yml` asks the site and its database every four hours, without any key, and fails when one of them does not answer (GitHub then emails the owner). GitHub turns scheduled workflows off after 60 days without activity in the repository: enable it again in the Actions tab.
- CI (`.github/workflows/ci.yml`) runs lint, types, unit tests, build and the agent tests. It has no secrets, so the integration and browser tests only run locally.
- Anonymous users accumulate and are deleted by a daily job once idle (docs/DATABASE.md, Retention).
