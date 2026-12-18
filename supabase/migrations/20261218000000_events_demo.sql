-- M1.2: events table, RLS, demo quota and the demo insert function.
-- Clients can only SELECT their own rows. All demo writes go through
-- public.insert_demo_events (SECURITY DEFINER, pinned search_path).

create table public.events (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references auth.users (id) on delete cascade,
  event_id   uuid not null default gen_random_uuid(),
  ts         timestamptz not null default now(),
  source     text not null check (source in ('auth', 'firewall', 'system', 'web')),
  category   text not null check (char_length(category) between 1 and 64),
  severity   text not null check (severity in ('info', 'low', 'medium', 'high', 'critical')),
  action     text not null check (char_length(action) between 1 and 64),
  outcome    text not null check (outcome in ('success', 'failure', 'deny', 'allow', 'unknown')),
  src_ip     inet,
  user_name  text check (char_length(user_name) <= 128),
  host       text check (char_length(host) <= 255),
  message    text check (char_length(message) <= 1024),
  metadata   jsonb not null default '{}'::jsonb check (pg_column_size(metadata) <= 4096),
  is_demo    boolean not null default false,
  created_at timestamptz not null default now(),
  unique (owner_id, event_id)
);

create index events_owner_ts_idx on public.events (owner_id, ts desc);
create index events_demo_created_idx on public.events (created_at) where is_demo;

alter table public.events enable row level security;

-- Supabase grants broad default privileges; reduce to least privilege.
revoke all on table public.events from anon, authenticated;
grant select on table public.events to authenticated;

create policy events_select_own on public.events
  for select to authenticated
  using (owner_id = (select auth.uid()));

-- Per-user fixed-window call counter (server-side only: RLS on, no policies, no grants).
create table public.demo_quota (
  owner_id     uuid primary key references auth.users (id) on delete cascade,
  window_start timestamptz not null,
  calls        integer not null
);
alter table public.demo_quota enable row level security;
revoke all on table public.demo_quota from anon, authenticated;

create function public.insert_demo_events(p_events jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_count   integer;
  v_calls   integer;
  v_window  timestamptz := date_trunc('minute', now());
  c_max_batch constant integer := 20;
  c_max_calls_per_min constant integer := 10;
  c_max_rows_per_user constant integer := 200;
  c_ttl constant interval := interval '24 hours';
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  -- Demo mode is for anonymous sessions only; private users never write through here.
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then
    raise exception 'demo writes are restricted to anonymous sessions' using errcode = '42501';
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    raise exception 'events must be a JSON array' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_events);
  if v_count < 1 or v_count > c_max_batch then
    raise exception 'batch size must be between 1 and %', c_max_batch using errcode = '22023';
  end if;

  -- Atomic fixed-window rate limit per user.
  insert into public.demo_quota as q (owner_id, window_start, calls)
  values (v_uid, v_window, 1)
  on conflict (owner_id) do update
    set calls = case when q.window_start = excluded.window_start then q.calls + 1 else 1 end,
        window_start = excluded.window_start
  returning q.calls into v_calls;
  if v_calls > c_max_calls_per_min then
    raise exception 'rate limit exceeded' using errcode = '54000';
  end if;

  -- Opportunistic TTL cleanup of expired demo rows (bounded batch).
  delete from public.events
  where id in (
    select id from public.events
    where is_demo and created_at < now() - c_ttl
    limit 100
  );

  -- Rolling per-user cap: drop the oldest rows to make room.
  delete from public.events
  where id in (
    select id from public.events
    where owner_id = v_uid
    order by ts desc, created_at desc
    offset greatest(c_max_rows_per_user - v_count, 0)
  );

  insert into public.events
    (owner_id, event_id, ts, source, category, severity, action, outcome,
     src_ip, user_name, host, message, metadata, is_demo)
  select v_uid,
         coalesce(x.event_id, gen_random_uuid()),
         coalesce(x.ts, now()),
         x.source, x.category, x.severity, x.action, x.outcome,
         x.src_ip, x.user_name, x.host, x.message,
         coalesce(x.metadata, '{}'::jsonb),
         true
  from jsonb_to_recordset(p_events) as x(
    event_id uuid, ts timestamptz, source text, category text, severity text,
    action text, outcome text, src_ip inet, user_name text, host text,
    message text, metadata jsonb
  );

  return v_count;
end;
$$;

revoke all on function public.insert_demo_events(jsonb) from public, anon;
grant execute on function public.insert_demo_events(jsonb) to authenticated;

-- Realtime: postgres_changes honors RLS for subscribers.
alter publication supabase_realtime add table public.events;
