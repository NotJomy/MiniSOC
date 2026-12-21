-- M3 review fixes: detection counts stored events over a sliding window instead of keeping
-- fixed-window counters.
-- 1. A login is only "after brute force" if enough failures really precede it.
-- 2. Arrival order does not matter: late events re-evaluate the windows they belong to.
-- 3. Attacks that straddle a window boundary are detected.
-- 4. The whole batch is evaluated before alerting, so event_count is the count at alert time.
-- 5. Demo cleanup never waits on rows locked by another user's transaction.

create index events_detection_idx on public.events (owner_id, src_ip, ts)
  where src_ip is not null;

create or replace function public.detect_events(p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_bf_threshold constant integer := 5;
  c_bf_window    constant interval := interval '5 minutes';
  c_ps_threshold constant integer := 8; -- distinct ports
  c_ps_window    constant interval := interval '1 minute';
  c_port_format  constant text := '^[1-9][0-9]{0,4}$';
  c_max_alerts_per_user constant integer := 20;
  c_max_demo_alerts     constant integer := 5000;
  v_key    bigint;
  v_cursor timestamptz;
  g        record; -- new events grouped by source
  hit      record; -- window that reached a threshold
begin
  if p_ids is null or cardinality(p_ids) = 0 then
    return;
  end if;

  -- Serialize per (owner, source IP): once the lock is held, the next statement sees everything
  -- committed by the requests that held it before. Same order everywhere, so no deadlocks.
  for v_key in
    select distinct hashtextextended(ev.owner_id::text || '|' || host(ev.src_ip), 0)
    from public.events ev
    where ev.id = any (p_ids) and ev.src_ip is not null
    order by 1
  loop
    perform pg_advisory_xact_lock(v_key);
  end loop;

  -- A new event can only complete windows ending between itself and one window later.
  -- An alert silences its rule and source for one window around its last_seen.

  -- Logins ------------------------------------------------------------------------------------
  for g in
    select ev.owner_id, ev.is_demo, ev.src_ip, min(ev.ts) as lo, max(ev.ts) as hi
    from public.events ev
    where ev.id = any (p_ids) and ev.src_ip is not null
      and ev.category = 'login' and ev.outcome in ('failure', 'success')
    group by ev.owner_id, ev.is_demo, ev.src_ip
  loop
    -- brute_force: report the largest window of each burst.
    v_cursor := '-infinity';
    loop
      with windows as (
        select ev.ts, ev.user_name,
               count(*) over w as n,
               min(ev.ts) over w as first_ts
        from public.events ev
        where ev.owner_id = g.owner_id and ev.is_demo = g.is_demo and ev.src_ip = g.src_ip
          and ev.category = 'login' and ev.outcome = 'failure'
          and ev.ts between g.lo - c_bf_window and g.hi + c_bf_window
        window w as (order by ev.ts range between c_bf_window preceding and current row)
      ), candidates as (
        select * from windows
        where windows.n >= c_bf_threshold and windows.ts >= g.lo and windows.ts > v_cursor
          and not exists (
            select 1 from public.alerts al
            where al.owner_id = g.owner_id and al.is_demo = g.is_demo
              and al.rule_id = 'brute_force' and al.subject = host(g.src_ip)
              and al.last_seen between windows.ts - c_bf_window and windows.ts + c_bf_window
          )
      )
      select * into hit
      from candidates
      where candidates.ts <= (select min(candidates.ts) from candidates) + c_bf_window
      order by candidates.n desc, candidates.ts desc
      limit 1;
      exit when not found;

      insert into public.alerts
        (owner_id, rule_id, severity, subject, window_start, event_count, first_seen,
         last_seen, user_name, is_demo)
      values (g.owner_id, 'brute_force', 'high', host(g.src_ip), hit.first_ts, hit.n,
              hit.first_ts, hit.ts, hit.user_name, g.is_demo)
      on conflict (owner_id, rule_id, subject, window_start, is_demo) do nothing;
      v_cursor := hit.ts;
    end loop;

    -- login_after_brute_force: report the first successful login.
    v_cursor := '-infinity';
    loop
      with windows as (
        select ev.ts, ev.user_name, ev.outcome,
               count(*) filter (where ev.outcome = 'failure') over w as n,
               min(ev.ts) filter (where ev.outcome = 'failure') over w as first_ts
        from public.events ev
        where ev.owner_id = g.owner_id and ev.is_demo = g.is_demo and ev.src_ip = g.src_ip
          and ev.category = 'login' and ev.outcome in ('failure', 'success')
          and ev.ts between g.lo - c_bf_window and g.hi + c_bf_window
        window w as (order by ev.ts range between c_bf_window preceding and current row)
      )
      select * into hit
      from windows
      where windows.outcome = 'success' and windows.n >= c_bf_threshold
        and windows.ts >= g.lo and windows.ts > v_cursor
        and not exists (
          select 1 from public.alerts al
          where al.owner_id = g.owner_id and al.is_demo = g.is_demo
            and al.rule_id = 'login_after_brute_force' and al.subject = host(g.src_ip)
            and al.last_seen between windows.ts - c_bf_window and windows.ts + c_bf_window
        )
      order by windows.ts
      limit 1;
      exit when not found;

      insert into public.alerts
        (owner_id, rule_id, severity, subject, window_start, event_count, first_seen,
         last_seen, user_name, is_demo)
      values (g.owner_id, 'login_after_brute_force', 'critical', host(g.src_ip), hit.first_ts,
              hit.n, hit.first_ts, hit.ts, hit.user_name, g.is_demo)
      on conflict (owner_id, rule_id, subject, window_start, is_demo) do nothing;
      v_cursor := hit.ts;
    end loop;
  end loop;

  -- Port scans ----------------------------------------------------------------------------------
  for g in
    select ev.owner_id, ev.is_demo, ev.src_ip, min(ev.ts) as lo, max(ev.ts) as hi
    from public.events ev
    where ev.id = any (p_ids) and ev.src_ip is not null
      and ev.category = 'network' and ev.outcome = 'deny'
      and (ev.metadata ->> 'dst_port') ~ c_port_format
    group by ev.owner_id, ev.is_demo, ev.src_ip
  loop
    -- Cheap exit for the common case: a source that keeps hitting the same few ports.
    continue when (
      select count(distinct ev.metadata ->> 'dst_port')
      from public.events ev
      where ev.owner_id = g.owner_id and ev.is_demo = g.is_demo and ev.src_ip = g.src_ip
        and ev.category = 'network' and ev.outcome = 'deny'
        and (ev.metadata ->> 'dst_port') ~ c_port_format
        and ev.ts between g.lo - c_ps_window and g.hi + c_ps_window
    ) < c_ps_threshold;

    v_cursor := '-infinity';
    loop
      with ends as (
        select distinct ev.ts
        from public.events ev
        where ev.owner_id = g.owner_id and ev.is_demo = g.is_demo and ev.src_ip = g.src_ip
          and ev.category = 'network' and ev.outcome = 'deny'
          and (ev.metadata ->> 'dst_port') ~ c_port_format
          and ev.ts between g.lo and g.hi + c_ps_window
          and ev.ts > v_cursor
          and not exists (
            select 1 from public.alerts al
            where al.owner_id = g.owner_id and al.is_demo = g.is_demo
              and al.rule_id = 'port_scan' and al.subject = host(g.src_ip)
              and al.last_seen between ev.ts - c_ps_window and ev.ts + c_ps_window
          )
      ), candidates as (
        select ends.ts, w.n, w.first_ts
        from ends
        cross join lateral (
          select count(distinct ev.metadata ->> 'dst_port') as n, min(ev.ts) as first_ts
          from public.events ev
          where ev.owner_id = g.owner_id and ev.is_demo = g.is_demo and ev.src_ip = g.src_ip
            and ev.category = 'network' and ev.outcome = 'deny'
            and (ev.metadata ->> 'dst_port') ~ c_port_format
            and ev.ts between ends.ts - c_ps_window and ends.ts
        ) w
        where w.n >= c_ps_threshold
      )
      select * into hit
      from candidates
      where candidates.ts <= (select min(candidates.ts) from candidates) + c_ps_window
      order by candidates.n desc, candidates.ts desc
      limit 1;
      exit when not found;

      insert into public.alerts
        (owner_id, rule_id, severity, subject, window_start, event_count, first_seen,
         last_seen, user_name, is_demo)
      values (g.owner_id, 'port_scan', 'medium', host(g.src_ip), hit.first_ts, hit.n,
              hit.first_ts, hit.ts, null, g.is_demo)
      on conflict (owner_id, rule_id, subject, window_start, is_demo) do nothing;
      v_cursor := hit.ts;
    end loop;
  end loop;

  -- Demo cleanup (real alerts are never deleted) ------------------------------------------------
  select ev.owner_id, ev.is_demo into g from public.events ev where ev.id = p_ids[1];
  if g.is_demo then
    delete from public.alerts where id in (
      select al.id from public.alerts al
      where al.id in (
        select x.id from public.alerts x
        where x.owner_id = g.owner_id and x.is_demo
        order by x.created_at desc, x.id
        offset c_max_alerts_per_user
      )
      for update skip locked);
    delete from public.alerts where id in (
      select al.id from public.alerts al
      where al.is_demo and al.created_at < now() - interval '24 hours'
      limit 100
      for update skip locked);
    delete from public.alerts where id in (
      select al.id from public.alerts al
      where al.id in (
        select x.id from public.alerts x
        where x.is_demo
        order by x.created_at desc
        offset c_max_demo_alerts limit 100
      )
      for update skip locked);
  end if;
end;
$$;

-- Derived counts only, no longer used.
drop table public.detection_counters;
