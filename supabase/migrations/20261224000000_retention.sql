-- M6.2: scheduled cleanup, retention of real data and a daily storage quota per agent.
-- Needs the pg_cron extension (available in Supabase). Reasons and measurements: docs/DATABASE.md.

-- Least privilege: until now service_role had whatever the default privileges of the project give.
revoke all on table public.events, public.demo_quota from service_role;
grant select on table public.events to service_role;

-- Storage quota ------------------------------------------------------------------------------
-- In bytes, not rows: the largest event takes 13 times the space of a typical one. Over the quota
-- new events are refused; deleting old ones would let a stolen token erase the evidence.
alter table public.agents
  add column daily_quota_bytes integer not null default 8388608
    check (daily_quota_bytes between 1 and 104857600);

-- Same as 20261221000000_detection, plus the quota. For these keys rate_limits.calls holds bytes.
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
  v_quota    integer;
  v_used     integer;
  v_size     integer;
  v_key      text := 'ingest-day:' || p_agent_id;
  v_today    timestamptz := date_trunc('day', now(), 'UTC');
  c_max_batch constant integer := 100;
  c_index_bytes constant integer := 300; -- measured index cost of one event
begin
  select a.owner_id, a.daily_quota_bytes into v_owner, v_quota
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

  -- Checked before inserting, so a sender over its quota leaves no dead rows behind. The batch that
  -- crosses the limit is stored whole. The row lock serializes the requests of one agent.
  insert into public.rate_limits as r (key, window_start, calls)
  values (v_key, v_today, 0)
  on conflict (key) do update
    set calls = case when r.window_start = excluded.window_start then r.calls else 0 end,
        window_start = excluded.window_start
  returning r.calls into v_used;
  if v_used >= v_quota then
    raise exception 'daily storage quota exceeded' using errcode = '54000';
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
  returning id, pg_column_size(events.*) + c_index_bytes as size
  )
  select array_agg(id), count(*), coalesce(sum(size), 0) into v_ids, v_inserted, v_size from inserted;

  update public.rate_limits set calls = calls + v_size where key = v_key;

  -- Only new rows are evaluated: duplicates never count twice.
  perform public.detect_events(v_ids);

  update public.agents set last_seen_at = now() where id = p_agent_id;
  return v_inserted;
end;
$$;

-- Cleanup --------------------------------------------------------------------------------------
-- Run by pg_cron as the owner of the tables: SECURITY INVOKER, and no application role may call them.

-- insert_demo_events already deletes expired rows, but only while somebody uses the demo.
create function public.purge_demo_data()
returns void
language plpgsql
set search_path = ''
as $$
begin
  -- Skipping locked rows: never waits for (nor deadlocks with) the cleanup of a running simulation.
  delete from public.events where id in (
    select ev.id from public.events ev
    where ev.is_demo and ev.created_at < now() - interval '24 hours'
    for update skip locked);
  delete from public.alerts where id in (
    select al.id from public.alerts al
    where al.is_demo and al.created_at < now() - interval '24 hours'
    for update skip locked);
end;
$$;
revoke all on function public.purge_demo_data() from public, anon, authenticated, service_role;

create function public.purge_old_data()
returns void
language plpgsql
set search_path = ''
as $$
begin
  -- By arrival time (created_at), which the sender cannot choose.
  delete from public.events where not is_demo and created_at < now() - interval '30 days';
  delete from public.alerts where not is_demo and created_at < now() - interval '90 days';

  -- Old anonymous visitors. Those with events (active in the last day) or agents are kept.
  delete from auth.users u
  where u.is_anonymous
    and u.created_at < now() - interval '30 days'
    and not exists (select 1 from public.events ev where ev.owner_id = u.id)
    and not exists (select 1 from public.agents ag where ag.owner_id = u.id);

  -- pg_cron never cleans its own history.
  delete from cron.job_run_details where end_time < now() - interval '7 days';
end;
$$;
revoke all on function public.purge_old_data() from public, anon, authenticated, service_role;

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('minisoc-purge-demo', '17 * * * *', 'select public.purge_demo_data()');
select cron.schedule('minisoc-purge-old', '43 3 * * *', 'select public.purge_old_data()');
