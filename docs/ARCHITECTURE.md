# Architecture

Modular monolith on Next.js (App Router), deployed to Vercel; Supabase as managed Postgres/Auth/Realtime.

```
Python agent ──HTTPS POST (Bearer token + timestamp)──► /api/ingest (Vercel Function)
                                                          │ Zod → normalize → idempotent insert
                                                          ▼
                                             Supabase Postgres (events, alerts, counters…)
                                                          │ atomic SQL detection state
                                                          ▼
Dashboard ◄──WSS Supabase Realtime (postgres_changes, RLS-filtered)──┘
```

## Layers
`src/app` (pages, thin route handlers: validate → authenticate → delegate) → `src/server` (ingest, detection, agents, demo) → `src/data` (only Supabase access) ; `src/lib` (Zod schemas, pure utils, validated config). Repo layout in CLAUDE.md/README.

## Decisions
1. **WebSocket only via Supabase Realtime.** Vercel Functions cannot hold persistent connections. *Rejected:* custom WS server (needs a separate host).
2. **Realtime = `postgres_changes` on `events`/`alerts`.** Honors RLS automatically. Less scalable than Broadcast; fine for MVP. *Alternative:* private Broadcast channels (revisit if limits hit).
3. **Stateless detection.** Runs inside the ingest request; window counters live in Postgres (`INSERT … ON CONFLICT DO UPDATE`, atomic). Rules are pure TS (unit-testable). No cron dependency (Vercel Hobby crons are limited).
4. **Idempotency.** Agent-generated `event_id`; `UNIQUE(agent_id, event_id)`; retries are no-ops (HTTP 200). Alert dedup key `(rule_id, subject, window_start)`.
5. **Agent auth.** 256-bit random token; only SHA-256 hash stored; visible prefix; `revoked_at`, `last_seen_at`. Anti-replay: timestamp header within ±5 min + unique `event_id`. Per-request HMAC = optional later.
6. **Keys.** Service-role key server-only (Vercel env, never `NEXT_PUBLIC_*`), used by ingest/admin paths. Browser uses anon key + user JWT ⇒ RLS.
7. **Two modes.** Private: Supabase Auth magic link, rows owned via `owner_id`. Demo: `signInAnonymously()`, same tables, `is_demo` flag, RLS by `auth.uid()`, quotas + TTL cleanup. Demo cannot create/use agents.
8. **Rate limiting without Redis.** Fixed-window counters in Postgres via atomic SQL function (per agent for ingest; per anon user/IP for demo). MVP-grade; Vercel Firewall as extra layer.
9. **Input limits.** Body cap (~16 KB/event, ≤100 events/batch), Zod `.strict()`, max string lengths, bounded `metadata`.
10. **Web security.** Bearer ingest ⇒ no CSRF; cookie-based endpoints check `Origin`; CSP + security headers; WS auth by JWT (not cookies) mitigates CSWSH.
11. **Audit.** Append-only `audit_log` (agent create/revoke, auth events); no UPDATE/DELETE for app roles.

## Free-tier fit
Limits must be verified against official docs at M1 and recorded with date in DEPLOYMENT.md. Known concerns: Supabase project pausing after inactivity, Realtime connection/message caps, anonymous users counted as MAU, Vercel Hobby non-commercial terms and function timeouts.
