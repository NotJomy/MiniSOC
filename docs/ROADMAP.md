# Roadmap

Each milestone ends in a working, stable state and **requires explicit approval** before the next starts. Every milestone has: objective, scope, tasks, concepts to learn, dependencies, security considerations, acceptance criteria, tests, expected outcome — detailed in its plan at kickoff (plan mode).

| M | Objective | Acceptance criteria |
|---|---|---|
| **M0** | Planning & Claude Code setup | CLAUDE.md, `.claude/settings.json`, docs approved by owner; repo clean |
| **M1** | Skeleton + **first public Vercel deploy** | Next.js (TS strict, Tailwind, shadcn); lint/typecheck/test/build green; Supabase connected; anonymous demo session; `events` table with RLS; Live Events page receives simulated events over WSS; public URL; security headers; no secrets in repo; test proving user A cannot read user B's events; real plan limits recorded in DEPLOYMENT.md |
| **M2** | Authenticated ingestion | `POST /api/ingest` (Zod strict, size limits); hashed revocable agent tokens; idempotent (same event twice = 1 row); replay outside window rejected; rate limit; integration tests |
| **M3** | Detection engine + Alerts | Rules unit-tested; state in Postgres; N parallel requests ⇒ exactly 1 alert; Alerts page live |
| **M4** | Python agent + Agents page | Agent with retries and stable `event_id`; heartbeat; online/stale; revocation effective |
| **M5** | Overview + history | Recharts charts, filters, cursor pagination, indexes checked with `EXPLAIN` |
| **M6** | Demo scenarios + hardening | Per-session isolated scenarios, quotas, TTL cleanup; `/security-review`; offensive tests on own deployment only; threat model closed |
| **M6b** | Open/acknowledged alerts (MVP scope left out of M3) | Owner can acknowledge and reopen own alerts, nobody else's; no other field writable; filter by status in History |
| **M7** | Portfolio polish | README with screenshots/architecture; Playwright E2E for critical flows; final PROGRESS |

## WebSocket labs (parallel track, never blocks milestones)
Not started. They will live in `labs/websocket/`, built when the owner chooses:
- L1 Upgrade handshake by hand (`Sec-WebSocket-Key/Accept`)
- L2 Frames, opcodes, masking over raw TCP (Node `net`)
- L3 Ping/pong and close codes
- L4 Reconnection with backoff + connection authentication + channel subscriptions
- L5 CSWSH (vulnerable vs fixed, localhost only) and backpressure
- L6 Inspect Supabase Realtime traffic in DevTools (Phoenix protocol over WS) vs native WS

## Planned Claude Code additions
- M1: skill `supabase-rls` (migration template, RLS checklist, realtime+RLS pattern).
- With labs: skill `websocket-lab`.
- M6: optional read-only `security-reviewer` subagent.
