# Database

## Policy
- Every table: RLS enabled in the same migration that creates it; deny by default; `revoke all` from `anon, authenticated`, then grant the minimum.
- Migrations: versioned SQL in `supabase/migrations/`, applied via Supabase CLI (`npx`, no Docker); never edit an applied migration.
- Every RLS policy is covered by an integration test with two distinct users (`tests/integration/`).
- Service-role key: server-only, used solely by `src/data/supabase/admin.ts` (ingest) and the local `agent-token` CLI. The demo path never uses it.

## Implemented (M1.2)
| Object | Purpose | Access |
|---|---|---|
| `events` | normalized events; `unique(owner_id, event_id)`; CHECK limits on all fields; `metadata` ≤ 4 KB | `SELECT` own rows (`owner_id = auth.uid()`); no client INSERT/UPDATE/DELETE |
| `demo_quota` | per-user fixed-window call counter | none (server-side function only) |
| `insert_demo_events(jsonb)` | only write path for demo events; `SECURITY DEFINER`, `search_path=''` | `authenticated` role, anonymous sessions only |

`insert_demo_events` rules: caller must be authenticated **and** anonymous (`is_anonymous` claim); batch 1–20; ≤10 calls/min/user; rolling cap of 200 rows/user (oldest dropped); opportunistic TTL delete of demo rows older than 24 h (≤100 per call); `owner_id` always `auth.uid()`, `is_demo = true`, never taken from the payload.

The per-user 200-row cap counts demo rows only (`20261220000001`): real ingested events are never deleted by the simulator.

Since `20261219000000_demo_limits`: demo messages ≤256 chars, metadata ≤512 bytes, recent `ts` only, a global rolling cap of 20,000 demo rows, and the publication sends inserts only.

`events` is in the `supabase_realtime` publication; subscribers receive only rows allowed by the SELECT policy.

## Implemented (M2.1, migration `20261220000000_ingest`)
| Object | Purpose | Access |
|---|---|---|
| `agents` | one row per agent: `token_hash` (SHA-256 hex, unique), `token_prefix`, `revoked_at`, `last_seen_at` | clients `SELECT` own rows via column grant (never `token_hash`); writes by `service_role` only |
| `events.agent_id` | sender; unique `(agent_id, event_id)` where not null = idempotency key (per agent). Since `20261220000001_ingest_review_fixes` the M1 `unique(owner_id, event_id)` only applies to demo rows (`agent_id is null`) | as `events` |
| `rate_limits` + `consume_rate_limit(key, limit, window_s)` | atomic fixed-window counter (one row per key) | `service_role` executes; table has no grants |
| `audit_log` | append-only (`agent.create`, `agent.revoke`) | clients `SELECT` own; `service_role` `SELECT`/`INSERT` only (no UPDATE/DELETE for anyone) |
| `ingest_events(agent_id, jsonb)` | idempotent insert (`ON CONFLICT (agent_id, event_id) DO NOTHING`), `owner_id` from the agent row, rejects revoked agents, batch ≤100, error 22023 if any `ts` is outside [-7 d, +5 min], updates `last_seen_at` | `service_role` only |

## Planned (later milestones)
`alerts`, `detection_counters` (M3).

## Indexes
`events(owner_id, ts desc)`, partial `events(created_at) where is_demo`. Review with `EXPLAIN` in M5.

## Retention
Demo rows: 24 h TTL + 200-row cap per user. Private retention: to be decided against the 500 MB free-tier cap.
