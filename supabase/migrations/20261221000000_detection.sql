-- M3: detection engine and alerts. Rules run inside the same transaction that inserts the
-- events, over the rows actually inserted, so a retry never counts twice and a failure never
-- loses a detection. Clients can only SELECT their own alerts.

-- Window counters (server-side only: RLS on, no policies, no grants) --------------------------
create table public.detection_counters (
  owner_id     uuid not null references auth.users (id) on delete cascade,
  rule_id      text not null check (rule_id in ('brute_force', 'port_scan')),
  subject      text not null check (char_length(subject) between 1 and 64),
  window_start timestamptz not null,
  is_demo      boolean not null,
  hits         integer not null,
  ports        integer[] not null default '{}' check (cardinality(ports) <= 100),
  first_ts     timestamptz not null,
  last_ts      timestamptz not null,
  primary key (owner_id, rule_id, subject, window_start, is_demo)
);
create index detection_counters_window_idx on public.detection_counters (is_demo, window_start);
alter table public.detection_counters enable row level security;
revoke all on table public.detection_counters from anon, authenticated, service_role;

-- Alerts (immutable; the unique key is the dedup key) ----------------------------------------
create table public.alerts (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references auth.users (id) on delete cascade,
  rule_id      text not null
                 check (rule_id in ('brute_force', 'port_scan', 'login_after_brute_force')),
  severity     text not null check (severity in ('info', 'low', 'medium', 'high', 'critical')),
  subject      text not null check (char_length(subject) between 1 and 64),
  window_start timestamptz not null,
  event_count  integer not null check (event_count > 0),
  first_seen   timestamptz not null,
  last_seen    timestamptz not null,
  user_name    text check (char_length(user_name) <= 128),
  is_demo      boolean not null,
  created_at   timestamptz not null default now(),
  unique (owner_id, rule_id, subject, window_start, is_demo)
);
create index alerts_owner_created_idx on public.alerts (owner_id, created_at desc);
create index alerts_demo_created_idx on public.alerts (created_at) where is_demo;

alter table public.alerts enable row level security;
revoke all on table public.alerts from anon, authenticated, service_role;
grant select on table public.alerts to authenticated, service_role;

create policy alerts_select_own on public.alerts
  for select to authenticated
  using (owner_id = (select auth.uid()));

-- Publication already limited to inserts (20261219000000_demo_limits).
alter publication supabase_realtime add table public.alerts;

-- Detection ----------------------------------------------------------------------------------
-- Internal: only the two insert functions below call it, with ids they have just inserted.
create function public.detect_events(p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_bf_threshold constant integer := 5;
  c_bf_window    constant integer := 300; -- seconds
  c_ps_threshold constant integer := 8;   -- distinct ports
  c_ps_window    constant integer := 60;
  c_max_ports    constant integer := 100;
  c_max_alerts_per_user   constant integer := 50;
  c_max_counters_per_user constant integer := 200;
  c_max_demo_alerts       constant integer := 5000;
  c_max_demo_counters     constant integer := 5000;
  v_key     bigint;
  e         record;
  c         public.detection_counters%rowtype;
  v_subject text;
  v_window  timestamptz;
  v_port    integer;
  v_owner   uuid;
  v_demo    boolean;
begin
  if p_ids is null or cardinality(p_ids) = 0 then
    return;
  end if;

  -- Serialize per (owner, source IP) so concurrent requests see each other's counts.
  -- Every transaction takes its locks in the same order, so they cannot deadlock.
  for v_key in
    select distinct hashtextextended(ev.owner_id::text || '|' || host(ev.src_ip), 0)
    from public.events ev
    where ev.id = any (p_ids) and ev.src_ip is not null
    order by 1
  loop
    perform pg_advisory_xact_lock(v_key);
  end loop;

  -- Successful logins go last, after the failures of the same batch have been counted.
  for e in
    select ev.owner_id, ev.is_demo, ev.ts, ev.category, ev.outcome, ev.src_ip,
           ev.user_name, ev.metadata
    from public.events ev
    where ev.id = any (p_ids) and ev.src_ip is not null
    order by (ev.outcome = 'success'), ev.ts
  loop
    v_subject := host(e.src_ip);

    if e.category = 'login' and e.outcome = 'failure' then
      v_window := to_timestamp(floor(extract(epoch from e.ts) / c_bf_window) * c_bf_window);
      insert into public.detection_counters as d
        (owner_id, rule_id, subject, window_start, is_demo, hits, first_ts, last_ts)
      values (e.owner_id, 'brute_force', v_subject, v_window, e.is_demo, 1, e.ts, e.ts)
      on conflict (owner_id, rule_id, subject, window_start, is_demo) do update
        set hits = d.hits + 1,
            first_ts = least(d.first_ts, excluded.first_ts),
            last_ts = greatest(d.last_ts, excluded.last_ts)
      returning * into c;

      if c.hits >= c_bf_threshold then
        insert into public.alerts
          (owner_id, rule_id, severity, subject, window_start, event_count, first_seen,
           last_seen, user_name, is_demo)
        values (e.owner_id, 'brute_force', 'high', v_subject, v_window, c.hits, c.first_ts,
                c.last_ts, e.user_name, e.is_demo)
        on conflict (owner_id, rule_id, subject, window_start, is_demo) do nothing;
      end if;

    elsif e.category = 'login' and e.outcome = 'success' then
      v_window := to_timestamp(floor(extract(epoch from e.ts) / c_bf_window) * c_bf_window);
      -- The failures may sit in this window or in the previous one.
      select * into c
      from public.detection_counters d
      where d.owner_id = e.owner_id and d.is_demo = e.is_demo
        and d.rule_id = 'brute_force' and d.subject = v_subject
        and d.window_start in (v_window, v_window - make_interval(secs => c_bf_window))
        and d.hits >= c_bf_threshold
        and d.first_ts <= e.ts
        and d.last_ts >= e.ts - make_interval(secs => c_bf_window)
      order by d.window_start desc
      limit 1;

      if found then
        insert into public.alerts
          (owner_id, rule_id, severity, subject, window_start, event_count, first_seen,
           last_seen, user_name, is_demo)
        values (e.owner_id, 'login_after_brute_force', 'critical', v_subject, v_window, c.hits,
                c.first_ts, e.ts, e.user_name, e.is_demo)
        on conflict (owner_id, rule_id, subject, window_start, is_demo) do nothing;
      end if;

    elsif e.category = 'network' and e.outcome = 'deny'
          and (e.metadata ->> 'dst_port') ~ '^[0-9]{1,5}$' then
      v_port := (e.metadata ->> 'dst_port')::integer;
      v_window := to_timestamp(floor(extract(epoch from e.ts) / c_ps_window) * c_ps_window);
      insert into public.detection_counters as d
        (owner_id, rule_id, subject, window_start, is_demo, hits, ports, first_ts, last_ts)
      values (e.owner_id, 'port_scan', v_subject, v_window, e.is_demo, 1, array[v_port],
              e.ts, e.ts)
      on conflict (owner_id, rule_id, subject, window_start, is_demo) do update
        set hits = d.hits + 1,
            ports = case
              when v_port = any (d.ports) or cardinality(d.ports) >= c_max_ports then d.ports
              else d.ports || v_port
            end,
            first_ts = least(d.first_ts, excluded.first_ts),
            last_ts = greatest(d.last_ts, excluded.last_ts)
      returning * into c;

      if cardinality(c.ports) >= c_ps_threshold then
        insert into public.alerts
          (owner_id, rule_id, severity, subject, window_start, event_count, first_seen,
           last_seen, user_name, is_demo)
        values (e.owner_id, 'port_scan', 'medium', v_subject, v_window, cardinality(c.ports),
                c.first_ts, c.last_ts, null, e.is_demo)
        on conflict (owner_id, rule_id, subject, window_start, is_demo) do nothing;
      end if;
    end if;
  end loop;

  -- Opportunistic, bounded cleanup. SKIP LOCKED avoids waiting on other transactions.
  select ev.owner_id, ev.is_demo into v_owner, v_demo
  from public.events ev where ev.id = p_ids[1];

  if v_demo then
    delete from public.alerts where id in (
      select id from public.alerts
      where is_demo and created_at < now() - interval '24 hours'
      limit 100 for update skip locked);
    delete from public.alerts where id in (
      select id from public.alerts
      where owner_id = v_owner and is_demo
      order by created_at desc offset c_max_alerts_per_user);
    delete from public.alerts where id in (
      select id from public.alerts
      where is_demo
      order by created_at desc offset c_max_demo_alerts limit 100);

    delete from public.detection_counters where ctid in (
      select ctid from public.detection_counters
      where is_demo and window_start < now() - interval '25 hours'
      limit 100 for update skip locked);
    delete from public.detection_counters where ctid in (
      select ctid from public.detection_counters
      where owner_id = v_owner and is_demo
      order by window_start desc offset c_max_counters_per_user);
    delete from public.detection_counters where ctid in (
      select ctid from public.detection_counters
      where is_demo
      order by window_start desc offset c_max_demo_counters limit 100);
  else
    -- Events older than 7 days are rejected, so these windows can no longer change.
    delete from public.detection_counters where ctid in (
      select ctid from public.detection_counters
      where not is_demo and window_start < now() - interval '8 days'
      limit 100 for update skip locked);
  end if;
end;
$$;
revoke all on function public.detect_events(uuid[]) from public, anon, authenticated, service_role;

-- Same as 20261220000001_ingest_review_fixes, plus detection over the inserted rows.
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
  v_ids      uuid[];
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

  with inserted as (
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
  on conflict (agent_id, event_id) where agent_id is not null do nothing
  returning id
  )
  select array_agg(id), count(*) into v_ids, v_inserted from inserted;

  -- Only new rows are evaluated: duplicates never count twice.
  perform public.detect_events(v_ids);

  update public.agents set last_seen_at = now() where id = p_agent_id;
  return v_inserted;
end;
$$;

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
  v_ids     uuid[];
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

  with inserted as (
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
  )
  returning id
  )
  select array_agg(id) into v_ids from inserted;

  perform public.detect_events(v_ids);

  return v_count;
end;
$$;
