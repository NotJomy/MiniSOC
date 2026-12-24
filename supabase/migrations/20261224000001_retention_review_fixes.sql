-- M6.2: fixes from the review of 20261224000000_retention.
-- Deploy the application first: it must know the new rule before such an alert exists.

-- Quota alert -------------------------------------------------------------------------------
-- Failed logins count towards the quota, so anyone who can reach the host can use it up.
alter table public.alerts drop constraint alerts_rule_id_check;
alter table public.alerts add constraint alerts_rule_id_check
  check (rule_id in ('brute_force', 'port_scan', 'login_after_brute_force', 'ingest_quota_reached'));

-- Same as 20261224000000_retention, plus the alert.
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
  v_agent    text;
  v_quota    integer;
  v_used     integer;
  v_size     integer;
  v_key      text := 'ingest-day:' || p_agent_id;
  v_today    timestamptz := date_trunc('day', now(), 'UTC');
  c_max_batch constant integer := 100;
  c_index_bytes constant integer := 300; -- measured index cost of one event
begin
  select a.owner_id, a.daily_quota_bytes, left(a.name, 50) || ' (' || left(a.id::text, 8) || ')'
  into v_owner, v_quota, v_agent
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

  -- From here on this agent is refused, and nothing it sends is analysed: never let that go
  -- unnoticed, its heartbeat still says Online. Crossed once a day, or again if the quota is raised.
  if v_used + v_size >= v_quota then
    insert into public.alerts
      (owner_id, rule_id, severity, subject, window_start, event_count, first_seen, last_seen, is_demo)
    select v_owner, 'ingest_quota_reached', 'high', v_agent, now(), count(*), v_today, now(), false
    from public.events ev
    where ev.agent_id = p_agent_id and ev.created_at >= v_today
    on conflict do nothing;
  end if;

  -- Only new rows are evaluated: duplicates never count twice.
  perform public.detect_events(v_ids);

  update public.agents set last_seen_at = now() where id = p_agent_id;
  return v_inserted;
end;
$$;

-- Cleanup --------------------------------------------------------------------------------------
-- One job per concern: an error or a deadlock in one must not undo the others.
create or replace function public.purge_old_data()
returns void
language plpgsql
set search_path = ''
as $$
begin
  -- By arrival time (created_at), which the sender cannot choose.
  delete from public.events where not is_demo and created_at < now() - interval '30 days';
  delete from public.alerts where not is_demo and created_at < now() - interval '90 days';
end;
$$;

-- Old anonymous visitors. Kept while a session was refreshed in the last day: its access token may
-- still be valid, and the demo would fail for a visitor who no longer exists.
create function public.purge_idle_visitors()
returns void
language sql
set search_path = ''
as $$
  delete from auth.users u
  where u.is_anonymous
    and u.created_at < now() - interval '30 days'
    and not exists (
      select 1 from auth.sessions s
      where s.user_id = u.id
        and coalesce(s.refreshed_at at time zone 'utc', s.created_at) > now() - interval '1 day')
    and not exists (select 1 from public.events ev where ev.owner_id = u.id)
    and not exists (select 1 from public.agents ag where ag.owner_id = u.id);
$$;
revoke all on function public.purge_idle_visitors() from public, anon, authenticated, service_role;

select cron.schedule('minisoc-purge-visitors', '53 3 * * *', 'select public.purge_idle_visitors()');
-- pg_cron never cleans its own history.
select cron.schedule('minisoc-purge-cron-log', '3 4 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
