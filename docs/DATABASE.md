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
| `audit_log` | append-only (`agent.create`, `agent.rotate`, `agent.revoke`) | clients `SELECT` own; `service_role` `SELECT`/`INSERT` only (no UPDATE/DELETE for anyone) |
| `ingest_events(agent_id, jsonb)` | idempotent insert (`ON CONFLICT (agent_id, event_id) DO NOTHING`), `owner_id` from the agent row, rejects revoked agents, batch ≤100, error 22023 if any `ts` is outside [-7 d, +5 min], updates `last_seen_at` | `service_role` only |

## Implemented (M3, migrations `20261221000000_detection` + `20261221000001_detection_sliding_window` + `20261221000002_detection_clusters` + `20261221000003_detection_linear`)
| Object | Purpose | Access |
|---|---|---|
| `alerts` | detections, immutable except `acknowledged_at` (null: open), which only `set_alert_acknowledged` changes; `event_count` is the count when the alert was raised | `SELECT` own rows; `service_role` `SELECT`; no client writes; published to Realtime |
| `detect_events(uuid[])` | evaluates the rules for newly inserted events; called by `ingest_events` and `insert_demo_events` | internal, no role may execute it |

| Rule | Condition (same owner and `src_ip`, by event `ts`) | Severity |
|---|---|---|
| `brute_force` | ≥5 `login` failures within 5 min | high |
| `login_after_brute_force` | `login` success with ≥5 failures in the previous 5 min | critical |
| `port_scan` | ≥8 distinct `metadata.dst_port` in `network` denies within 1 min | medium |

After an alert, its rule stays silent for that source for one window around `last_seen` (`login_after_brute_force`: one per account that itself had failures from that IP in the window; other accounts behind the IP share one); an attack that continues raises another one. Demo alerts: 24 h TTL, 20 per user, 5,000 in total. The `detection_counters` table of the first migration was dropped by the second.

## Implemented (M5.1, migration `20261223000000_overview`)
| Object | Purpose | Access |
|---|---|---|
| `overview_stats(range)` | totals, time series, alerts per rule and top 5 source IPs for `1h`, `24h` or `7d` (anything else: error 22023) | `authenticated`; `SECURITY INVOKER`, so RLS filters the rows |

The window is the current partial bucket plus the previous ones, aligned to UTC. Events count by `ts`, alerts by `created_at`.

## Indexes
`events(owner_id, ts desc)`, partial `events(created_at) where is_demo`, partial `events(owner_id, src_ip, ts)` (detection, IP filter), `alerts(owner_id, created_at desc)`, and `events(owner_id, severity, ts desc, id desc)` (`20261223000001_events_severity_index`).

Measured on 2026-12-23 in Supabase with `scripts/sql/explain-history.sql` (RLS active, warm cache, 100,000 events and 5,000 alerts of one user, nothing committed):

| Query (51 rows) | Before | With candidate | Decision |
|---|---|---|---|
| events, first page | 0.8 ms, 10 buffers | 0.1 ms, 27 buffers (`id` tiebreak) | rejected: Postgres sorts ties itself |
| events, page after 50,000 rows | 0.2 ms | 0.1 ms (`id` tiebreak) | rejected |
| events, critical only | 12.9 ms, 38,948 rows discarded | 0.1 ms (severity) | added |
| events, critical, no match | 37.2 ms, 100,000 rows discarded | 0.1 ms (severity) | added |
| events, one IP | 0.1 ms | – | detection index is enough |
| alerts, critical only | 1.1 ms | 0.05 ms (severity) | rejected: few alerts |
| `overview_stats('7d')` | 94 ms | 163 ms (covering) | rejected: no gain |

No history query used a Seq Scan. The severity index costs about 8 MB per 120,000 events and, in a local Postgres 17, about 17% more time per bulk insert. A partial index on high/critical (160 kB) was rejected: with query parameters, generic plans ignore it. Filters by source or outcome alone have no index: a rare value still reads every event in the range.

`events(agent_id, created_at)` (`20261224000003_events_agent_created_idx`) replaces the index on `agent_id` alone. Counting the events of one agent today, for the quota alert, with 400,000 events: from 83 ms and 12,501 buffers to 2 ms and 71 (2026-12-24, local Postgres 17).

Events of the attack in the Overview (`scripts/sql/explain-attack.sql`, 2026-12-24, local Postgres 17, 100,000 events of one user, RLS active, warm cache): 0.04 ms for a normal attack, 0.4 ms with 40,000 failed logins, 13 ms with 40,000 allowed events of the same address to discard. Custom and generic plans both use the detection index, so there is no new one.

## Realtime without a session
`anon` may select only `id` on `events` and `alerts` (`20261224000002_realtime_silence`) and has no policy, so it reads no rows. Without that grant, Realtime sends every subscriber with the public key an empty "Error 401" message per inserted row.

## Retention
Migrations `20261224000000_retention` + `20261224000001_retention_review_fixes`. The functions run as the table owner through `pg_cron`; no API role may execute them.

| Job (UTC) | Function | Deletes |
|---|---|---|
| hourly, :17 | `purge_demo_data()` | demo events and alerts older than 24 h (`insert_demo_events` also does it, only while the demo is used) |
| daily, 03:43 | `purge_old_data()` | real events after 30 days and real alerts after 90 (by `created_at`) |
| daily, 03:53 | `purge_idle_visitors()` | anonymous users older than 30 days without events, agents or a session refreshed in the last day |
| daily, 04:03 | plain `delete` | `pg_cron` history after 7 days |

**Daily storage quota per agent:** `agents.daily_quota_bytes`, 8 MiB by default, reset at 00:00 UTC. `ingest_events` charges the stored size of each new event plus 300 bytes for its indexes, and refuses new batches (54000 → HTTP 429) once it is used up. Reaching it raises one `ingest_quota_reached` alert (high), because the agent still looks online. The agent keeps the refused events queued, and drops those that get older than 7 days. To accept them at once, raise the quota in the SQL Editor (at most 100 MiB): `update public.agents set daily_quota_bytes = 33554432 where id = '<agent-id>';`. Bytes and not rows, because an event of the maximum size takes about 8 KB against 620 bytes for a typical sshd one (measured on 2026-12-24, local Postgres 17, indexes included). Refusing and not deleting the oldest, because otherwise a stolen token could erase the evidence. `audit_log` has no retention.

`scripts/sql/test-retention.sql` tests all this in a transaction that is rolled back (test project only).

## Demo cleanup and cached plans
Until `20261224000004_demo_cleanup_plans`, the demo cleanup used `delete ... where id in (select ... for update skip locked)`. Planned while the table was almost empty, that is a nested loop that runs the subquery again for every row, and PL/pgSQL kept the plan for as long as the connection lived. Reproduced in a local Postgres 17 with 3,000 rows: 1 s and 3 s per statement, and over 40 s in the worst case, against about 5 ms with a good plan. It matches an intermittent failure of the integration suite (statement timeouts, connections waiting for a demo call that took 1.5 s).

Rule: a cleanup collects the ids into an array, locks the free ones and deletes by that array, so each step reads the table once whatever the plan. After the change, 80 combinations of table size at planning time and plan mode took at most 19 ms.
