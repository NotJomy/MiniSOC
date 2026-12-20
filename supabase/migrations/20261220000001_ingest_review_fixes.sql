-- M2.5 review fixes.
-- 1. Idempotency is per agent. The per-owner unique constraint from M1 made two agents of one
--    owner shadow each other's events and `ON CONFLICT DO NOTHING` hid it. It now only guards
--    demo rows (agent_id is null).
-- 2. The demo rolling cap must never delete real (non-demo) ingested events.
-- 3. Out-of-range timestamps are an error, not a silently skipped "duplicate".

alter table public.events drop constraint events_owner_id_event_id_key;
create unique index events_owner_event_demo_uidx on public.events (owner_id, event_id)
  where agent_id is null;

create or replace function public.ingest_events(p_agent_id uuid, p_events jsonb)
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

  if exists (
    select 1
    from jsonb_to_recordset(p_events) as x(ts timestamptz)
    where x.ts is null
       or x.ts not between now() - interval '7 days' and now() + interval '5 minutes'
  ) then
    raise exception 'event timestamp out of range' using errcode = '22023';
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
  on conflict (agent_id, event_id) where agent_id is not null do nothing;
  get diagnostics v_inserted = row_count;

  update public.agents set last_seen_at = now() where id = p_agent_id;
  return v_inserted;
end;
$$;

-- Same as 20261219000000_demo_limits, except the per-user cap only counts demo rows.
create or replace function public.insert_demo_events(p_events jsonb)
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
  c_max_demo_rows constant integer := 20000; -- across all users
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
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

  if exists (
    select 1
    from jsonb_to_recordset(p_events) as x(message text, metadata jsonb, ts timestamptz)
    where char_length(x.message) > 256
       or pg_column_size(x.metadata) > 512
       or x.ts not between now() - interval '1 day' and now() + interval '5 minutes'
  ) then
    raise exception 'event exceeds demo limits' using errcode = '22023';
  end if;

  insert into public.demo_quota as q (owner_id, window_start, calls)
  values (v_uid, v_window, 1)
  on conflict (owner_id) do update
    set calls = case when q.window_start = excluded.window_start then q.calls + 1 else 1 end,
        window_start = excluded.window_start
  returning q.calls into v_calls;
  if v_calls > c_max_calls_per_min then
    raise exception 'rate limit exceeded' using errcode = '54000';
  end if;

  delete from public.events
  where id in (
    select id from public.events
    where is_demo and created_at < now() - c_ttl
    limit 100
  );

  -- Rolling per-user cap: demo rows only, real ingested events are never touched.
  delete from public.events
  where id in (
    select id from public.events
    where owner_id = v_uid and is_demo
    order by ts desc, created_at desc
    offset greatest(c_max_rows_per_user - v_count, 0)
  );

  delete from public.events
  where id in (
    select id from public.events
    where is_demo
    order by created_at desc
    offset c_max_demo_rows - v_count
    limit 100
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
