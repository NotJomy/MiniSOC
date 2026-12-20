-- M2.1: authenticated ingestion. Agents with hashed revocable tokens, idempotent event
-- insert, Postgres rate limiting and an append-only audit log.
-- Writes happen only through the server (service_role); clients can only read their own rows.

-- Agents -------------------------------------------------------------------------------
create table public.agents (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references auth.users (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 64),
  token_hash   text not null unique check (token_hash ~ '^[0-9a-f]{64}$'), -- SHA-256 hex, never the token
  token_prefix text not null check (char_length(token_prefix) between 4 and 16),
  created_at   timestamptz not null default now(),
  revoked_at   timestamptz,
  last_seen_at timestamptz
);
create index agents_owner_idx on public.agents (owner_id);

alter table public.agents enable row level security;
revoke all on table public.agents from anon, authenticated, service_role;
-- Column-level grant: token_hash is never readable by clients.
grant select (id, owner_id, name, token_prefix, created_at, revoked_at, last_seen_at)
  on table public.agents to authenticated;
grant select, insert, update on table public.agents to service_role;

create policy agents_select_own on public.agents
  for select to authenticated
  using (owner_id = (select auth.uid()));

-- Events: link to the agent that sent them ------------------------------------------------
alter table public.events
  add column agent_id uuid references public.agents (id) on delete set null;
create index events_agent_idx on public.events (agent_id) where agent_id is not null;
-- Idempotency key for ingestion: the same agent can never store an event_id twice.
create unique index events_agent_event_uidx on public.events (agent_id, event_id)
  where agent_id is not null;

-- Rate limiting (server-side only) ----------------------------------------------------------
create table public.rate_limits (
  key          text primary key check (char_length(key) between 1 and 128),
  window_start timestamptz not null,
  calls        integer not null
);
alter table public.rate_limits enable row level security;
revoke all on table public.rate_limits from anon, authenticated, service_role;

-- Atomic fixed-window counter. Returns true while the caller is within the limit.
create function public.consume_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_start timestamptz;
  v_calls integer;
begin
  if p_key is null or char_length(p_key) not between 1 and 128
     or p_limit is null or p_limit < 1
     or p_window_seconds is null or p_window_seconds < 1 then
    raise exception 'invalid rate limit arguments' using errcode = '22023';
  end if;
  v_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into public.rate_limits as r (key, window_start, calls)
  values (p_key, v_start, 1)
  on conflict (key) do update
    set calls = case when r.window_start = excluded.window_start then r.calls + 1 else 1 end,
        window_start = excluded.window_start
  returning r.calls into v_calls;

  return v_calls <= p_limit;
end;
$$;
revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;

-- Audit log (append-only) -------------------------------------------------------------------
create table public.audit_log (
  id         bigint generated always as identity primary key,
  owner_id   uuid not null references auth.users (id) on delete cascade,
  agent_id   uuid,
  action     text not null check (char_length(action) between 1 and 64),
  detail     jsonb not null default '{}'::jsonb check (pg_column_size(detail) <= 2048),
  created_at timestamptz not null default now()
);
create index audit_log_owner_idx on public.audit_log (owner_id, created_at desc);

alter table public.audit_log enable row level security;
revoke all on table public.audit_log from anon, authenticated, service_role;
grant select on table public.audit_log to authenticated;
-- No UPDATE/DELETE/TRUNCATE grant for any application role.
grant select, insert on table public.audit_log to service_role;

create policy audit_log_select_own on public.audit_log
  for select to authenticated
  using (owner_id = (select auth.uid()));

-- Idempotent ingest ---------------------------------------------------------------------------
-- Called by the server after it authenticated the agent token. owner_id comes from the agent
-- row, never from the payload. Returns the number of rows actually inserted (duplicates skipped).
create function public.ingest_events(p_agent_id uuid, p_events jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner    uuid;
  v_count    integer;
  v_inserted integer;
  c_max_batch constant integer := 100;
begin
  select a.owner_id into v_owner
  from public.agents a
  where a.id = p_agent_id and a.revoked_at is null;
  if v_owner is null then
    raise exception 'unknown or revoked agent' using errcode = '28000';
  end if;

  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    raise exception 'events must be a JSON array' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_events);
  if v_count < 1 or v_count > c_max_batch then
    raise exception 'batch size must be between 1 and %', c_max_batch using errcode = '22023';
  end if;

  insert into public.events
    (owner_id, agent_id, event_id, ts, source, category, severity, action, outcome,
     src_ip, user_name, host, message, metadata, is_demo)
  select v_owner, p_agent_id, x.event_id, x.ts, x.source, x.category, x.severity, x.action,
         x.outcome, x.src_ip, x.user_name, x.host, x.message, coalesce(x.metadata, '{}'::jsonb),
         false
  from jsonb_to_recordset(p_events) as x(
    event_id uuid, ts timestamptz, source text, category text, severity text,
    action text, outcome text, src_ip inet, user_name text, host text,
    message text, metadata jsonb
  )
  where x.ts between now() - interval '7 days' and now() + interval '5 minutes'
  on conflict do nothing;
  get diagnostics v_inserted = row_count;

  update public.agents set last_seen_at = now() where id = p_agent_id;
  return v_inserted;
end;
$$;
revoke all on function public.ingest_events(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_events(uuid, jsonb) to service_role;
