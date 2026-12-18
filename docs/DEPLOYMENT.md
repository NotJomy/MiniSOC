# Deployment

Only platform for the app: **Vercel**. Backend services: **Supabase**. No other hosts.

## Environment variables
| Name | Scope | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | client+server | public |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | client+server | public, protected by RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | **server only** | never prefix `NEXT_PUBLIC_`, never commit |
Provide `.env.example` with names only; real values in `.env.local` (git-ignored) and Vercel project settings.

## Setup (filled in during M1)
1. Create Supabase project; enable anonymous sign-ins and email magic link; set auth redirect URLs.
2. Link repo to Vercel; set env vars; production branch `main`.
3. Apply migrations with Supabase CLI via `npx` (no Docker).
4. Verify public URL, WSS connection in DevTools, security headers.

## Free-plan limits (TO VERIFY in M1 from official docs — record value + date)
- Vercel Hobby: non-commercial use, function duration, cron frequency, no persistent WebSockets.
- Supabase Free: DB size, Realtime concurrent connections and messages/s, inactivity pause, MAU incl. anonymous users.
- Last verified: _not yet_.

## Operations
Keep-alive for the paused-project risk (manual ping or scheduled GitHub Action) — decide in M1/M6.
