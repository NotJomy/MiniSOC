# Database

## Policy
- Every table: RLS enabled in the same migration that creates it; deny by default; `revoke all` from `anon, authenticated`, then grant the minimum.
- Migrations: versioned SQL in `supabase/migrations/`, applied via Supabase CLI (`npx`, no Docker); never edit an applied migration.
- Every RLS policy is covered by an integration test with two distinct users (`tests/integration/`).
- Service-role key is not used in M1.

## Implemented (M1.2)
| Object | Purpose | Access |
|---|---|---|
| `events` | normalized events; `unique(owner_id, event_id)`; CHECK limits on all fields; `metadata` ≤ 4 KB | `SELECT` own rows (`owner_id = auth.uid()`); no client INSERT/UPDATE/DELETE |
| `demo_quota` | per-user fixed-window call counter | none (server-side function only) |
| `insert_demo_events(jsonb)` | only write path for demo events; `SECURITY DEFINER`, `search_path=''` | `authenticated` role, anonymous sessions only |

`insert_demo_events` rules: caller must be authenticated **and** anonymous (`is_anonymous` claim); batch 1–20; ≤10 calls/min/user; rolling cap of 200 rows/user (oldest dropped); opportunistic TTL delete of demo rows older than 24 h (≤100 per call); `owner_id` always `auth.uid()`, `is_demo = true`, never taken from the payload.

Since `20261219000000_demo_limits`: demo messages ≤256 chars, metadata ≤512 bytes, recent `ts` only, a global rolling cap of 20,000 demo rows, and the publication sends inserts only.

`events` is in the `supabase_realtime` publication; subscribers receive only rows allowed by the SELECT policy.

## Planned (later milestones)
`agents`, `agent_tokens` (hash only, revocable), `alerts`, `detection_counters`, `rate_limits`, `audit_log` (append-only). `events` gains `agent_id` in M2 (idempotency becomes `unique(agent_id, event_id)`).

## Indexes
`events(owner_id, ts desc)`, partial `events(created_at) where is_demo`. Review with `EXPLAIN` in M5.

## Retention
Demo rows: 24 h TTL + 200-row cap per user. Private retention: to be decided against the 500 MB free-tier cap.
