# Database (draft — migrations land in `supabase/migrations/`)

## Policy
- Every table: RLS enabled in the same migration that creates it; deny by default.
- Migrations are versioned SQL, applied via Supabase CLI (`npx`); never edit applied migrations.
- Every RLS policy is covered by a test with two distinct users.
- Service-role access only from server code.

## Tables (planned)
| Table | Purpose | Access |
|---|---|---|
| `agents` | registered agents (`owner_id`, name, `last_seen_at`) | owner read; server write |
| `agent_tokens` | token hash, prefix, `revoked_at` | server only (no client policy) |
| `events` | normalized events; `UNIQUE(agent_id,event_id)`; `owner_id`, `is_demo` | owner `SELECT`; inserts by server (demo: via server function) |
| `alerts` | rule hits; dedup key `(rule_id, subject, window_start)`; status open/acknowledged | owner read; owner update status only |
| `detection_counters` | window counters for rules | server only |
| `rate_limits` | `(key, window)` counters | server only |
| `audit_log` | append-only sensitive operations | owner read; server insert; no update/delete |
| `demo_sessions` | quota/TTL tracking for anonymous users | server only |

## Indexes (initial)
`events(owner_id, ts DESC)`, `events(agent_id, event_id)` unique, `alerts(owner_id, created_at DESC)`. Review with `EXPLAIN` in M5.

## Retention
Demo data TTL (hours); private data retention to be decided against the free-tier 500 MB cap.
