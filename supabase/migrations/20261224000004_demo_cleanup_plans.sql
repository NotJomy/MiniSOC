-- M6.5: demo cleanup whose cost does not depend on the query plan.
--
-- "delete ... where id in (select ... for update skip locked)" can be planned as a nested loop that
-- runs the subquery again for every row. PL/pgSQL keeps plans per connection, so one made while the
-- table was almost empty went on being used after it filled up: with 3,000 rows a simulation took
-- seconds instead of milliseconds, until the statement timeout, holding a pooled connection.
-- Now each step reads the table once: collect the ids, lock those that are free, delete them.

-- Same as 20261221000003_detection_linear, except for the demo cleanup at the end.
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
  v_key        bigint;
  v_rule       text;
  v_window     interval;
  v_end        timestamptz;      -- last stored event the new ones can affect
  v_silenced   tstzmultirange;   -- times already covered by an alert
  v_until      timestamptz;      -- silence created by this call
  v_group_from timestamptz;
  v_found      boolean;
  v_first      timestamptz;
  v_cur        refcursor;
  v_best_ts    timestamptz;
  v_best_n     bigint;
  v_best_user  text;
  v_old        uuid[];           -- demo alerts to delete
  g            record; -- cluster of new events from one source
  hit          record; -- window that reached a threshold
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

  -- A new event can only complete windows ending between itself and one window later. New
  -- events further apart than a window form separate clusters, so a batch mixing old and
  -- recent events never scans the history in between.
  for g in
    select y.kind, y.owner_id, y.is_demo, y.src_ip, min(y.ts) as lo, max(y.ts) as hi
    from (
      select x.*, count(*) filter (where x.starts_cluster)
                    over (partition by x.kind, x.owner_id, x.is_demo, x.src_ip
                          order by x.ts) as cluster
      from (
        select n.*,
               n.ts - lag(n.ts) over (partition by n.kind, n.owner_id, n.is_demo, n.src_ip
                                      order by n.ts)
                 > case n.kind when 'login' then c_bf_window else c_ps_window end
                 as starts_cluster
        from (
          select ev.owner_id, ev.is_demo, ev.src_ip, ev.ts,
                 case
                   when ev.category = 'login' and ev.outcome in ('failure', 'success')
                     then 'login'
                   when ev.category = 'network' and ev.outcome = 'deny'
                        and (ev.metadata ->> 'dst_port') ~ c_port_format
                     then 'scan'
                 end as kind
          from public.events ev
          where ev.id = any (p_ids) and ev.src_ip is not null
        ) n
        where n.kind is not null
      ) x
    ) y
    group by y.kind, y.owner_id, y.is_demo, y.src_ip, y.cluster
    order by lo
  loop
    if g.kind = 'login' then
      v_rule := 'brute_force';
      v_window := c_bf_window;
    else
      v_rule := 'port_scan';
      v_window := c_ps_window;
    end if;

    select max(ev.ts) into v_end
    from public.events ev
    where ev.owner_id = g.owner_id and ev.is_demo = g.is_demo and ev.src_ip = g.src_ip
      and ev.ts between g.lo and g.hi + v_window;

    -- brute_force / port_scan -----------------------------------------------------------------
    -- An alert silences its rule and source for one window around its last_seen.
    select coalesce(range_agg(tstzrange(al.last_seen - v_window, al.last_seen + v_window, '[]')),
                    '{}'::tstzmultirange)
    into v_silenced
    from public.alerts al
    where al.owner_id = g.owner_id and al.is_demo = g.is_demo
      and al.rule_id = v_rule and al.subject = host(g.src_ip)
      and al.last_seen between g.lo - v_window and v_end + v_window;

    -- During an ongoing attack everything is usually silenced: nothing to compute.
    if not v_silenced @> tstzrange(g.lo, v_end, '[]') then
      if g.kind = 'login' then
        open v_cur for
          select f.ts, f.user_name, f.n
          from (
            select ev.ts, ev.user_name, count(*) over w as n
            from public.events ev
            where ev.owner_id = g.owner_id and ev.is_demo = g.is_demo and ev.src_ip = g.src_ip
              and ev.category = 'login' and ev.outcome = 'failure'
              and ev.ts between g.lo - v_window and v_end
            window w as (order by ev.ts range between v_window preceding and current row)
          ) f
          where f.n >= c_bf_threshold and f.ts >= g.lo and not v_silenced @> f.ts
          order by f.ts;
      else
        -- Distinct ports in a sliding window, in one pass: a port enters when it was not seen
        -- during the previous window, and leaves one window after its last sighting.
        open v_cur for
          with sightings as (
            select distinct ev.ts, ev.metadata ->> 'dst_port' as port
            from public.events ev
            where ev.owner_id = g.owner_id and ev.is_demo = g.is_demo and ev.src_ip = g.src_ip
              and ev.category = 'network' and ev.outcome = 'deny'
              and (ev.metadata ->> 'dst_port') ~ c_port_format
              and ev.ts between g.lo - v_window and v_end
          ), neighbours as (
            select si.ts,
                   lag(si.ts) over p as prev_ts,
                   lead(si.ts) over p as next_ts
            from sightings si
            window p as (partition by si.port order by si.ts)
          ), changes as (
            select nb.ts as at, 0 as leaves,
                   case when nb.prev_ts >= nb.ts - v_window then 0 else 1 end as delta
            from neighbours nb
            union all
            select nb.ts + v_window, 1, -1
            from neighbours nb
            where nb.next_ts is null or nb.next_ts > nb.ts + v_window
          ), totals as (
            select ch.at, ch.leaves, sum(ch.delta) over (order by ch.at, ch.leaves) as n
            from changes ch
          )
          select distinct t.at as ts, null::text as user_name, t.n
          from totals t
          where t.leaves = 0 and t.n >= c_ps_threshold
            and t.at >= g.lo and not v_silenced @> t.at
          order by ts;
      end if;

      -- One alert per burst, describing its largest window.
      v_until := '-infinity';
      v_group_from := null;
      loop
        fetch v_cur into hit;
        v_found := found;
        if v_group_from is not null
           and (not v_found or hit.ts > v_group_from + v_window) then
          select min(ev.ts) into v_first
          from public.events ev
          where ev.owner_id = g.owner_id and ev.is_demo = g.is_demo and ev.src_ip = g.src_ip
            and ev.ts between v_best_ts - v_window and v_best_ts
            and case g.kind
                  when 'login' then ev.category = 'login' and ev.outcome = 'failure'
                  else ev.category = 'network' and ev.outcome = 'deny'
                       and (ev.metadata ->> 'dst_port') ~ c_port_format
                end;
          insert into public.alerts
            (owner_id, rule_id, severity, subject, window_start, event_count, first_seen,
             last_seen, user_name, is_demo)
          values (g.owner_id, v_rule, case g.kind when 'login' then 'high' else 'medium' end,
                  host(g.src_ip), v_first, v_best_n, v_first, v_best_ts, v_best_user, g.is_demo)
          on conflict do nothing;
          v_until := v_best_ts + v_window;
          v_group_from := null;
        end if;
        exit when not v_found;
        continue when hit.ts <= v_until;

        if v_group_from is null then
          v_group_from := hit.ts;
          v_best_n := 0;
        end if;
        if hit.n >= v_best_n then
          v_best_ts := hit.ts;
          v_best_n := hit.n;
          v_best_user := hit.user_name;
        end if;
      end loop;
      close v_cur;
    end if;

    -- login_after_brute_force -------------------------------------------------------------------
    continue when g.kind <> 'login' or not exists (
      select 1 from public.events ev
      where ev.owner_id = g.owner_id and ev.is_demo = g.is_demo and ev.src_ip = g.src_ip
        and ev.category = 'login' and ev.outcome = 'success'
        and ev.ts between g.lo and v_end
    );

    for hit in
      select distinct f.ts, f.user_name, f.n,
             -- The account itself was attacked, not just another one behind the same IP.
             coalesce(f.user_name is not null and f.user_failed_at >= f.ts - v_window, false)
               as attacked
      from (
        select ev.ts, ev.user_name, ev.outcome,
               count(*) filter (where ev.outcome = 'failure') over w as n,
               max(ev.ts) filter (where ev.outcome = 'failure')
                 over (partition by ev.user_name order by ev.ts) as user_failed_at
        from public.events ev
        where ev.owner_id = g.owner_id and ev.is_demo = g.is_demo and ev.src_ip = g.src_ip
          and ev.category = 'login' and ev.outcome in ('failure', 'success')
          and ev.ts between g.lo - v_window and v_end
        window w as (order by ev.ts range between v_window preceding and current row)
      ) f
      where f.outcome = 'success' and f.n >= c_bf_threshold and f.ts >= g.lo
      order by f.ts, attacked desc
    loop
      -- Attacked accounts are only silenced by their own alert, the rest by any alert.
      continue when exists (
        select 1 from public.alerts al
        where al.owner_id = g.owner_id and al.is_demo = g.is_demo
          and al.rule_id = 'login_after_brute_force' and al.subject = host(g.src_ip)
          and (not hit.attacked or al.user_name = hit.user_name)
          and al.last_seen between hit.ts - v_window and hit.ts + v_window
      );
      select min(ev.ts) into v_first
      from public.events ev
      where ev.owner_id = g.owner_id and ev.is_demo = g.is_demo and ev.src_ip = g.src_ip
        and ev.category = 'login' and ev.outcome = 'failure'
        and ev.ts between hit.ts - v_window and hit.ts;
      insert into public.alerts
        (owner_id, rule_id, severity, subject, window_start, event_count, first_seen,
         last_seen, user_name, is_demo)
      values (g.owner_id, 'login_after_brute_force', 'critical', host(g.src_ip), v_first,
              hit.n, v_first, hit.ts, hit.user_name, g.is_demo)
      on conflict do nothing;
    end loop;
  end loop;

  -- Demo cleanup (real alerts are never deleted) ------------------------------------------------
  select ev.owner_id, ev.is_demo into g from public.events ev where ev.id = p_ids[1];
  if g.is_demo then
    v_old := array(select x.id from public.alerts x
                   where x.owner_id = g.owner_id and x.is_demo
                   order by x.created_at desc, x.id
                   offset c_max_alerts_per_user)
          || array(select x.id from public.alerts x
                   where x.is_demo and x.created_at < now() - interval '24 hours'
                   limit 100)
          || array(select x.id from public.alerts x
                   where x.is_demo
                   order by x.created_at desc
                   offset c_max_demo_alerts limit 100);
    v_old := array(select al.id from public.alerts al
                   where al.id = any (v_old)
                   for update skip locked);
    delete from public.alerts where id = any (v_old);
  end if;
end;
$$;

-- Same as 20261221000003_detection_linear, except for the cleanup.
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
  v_old     uuid[]; -- rows to delete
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

  -- Expired rows, then the caps per user and across users. Demo rows only: real ingested events are
  -- never touched. Rows another session is deleting are skipped: waiting for them could deadlock.
  v_old := array(select x.id from public.events x
                 where x.is_demo and x.created_at < now() - c_ttl
                 limit 100)
        || array(select x.id from public.events x
                 where x.owner_id = v_uid and x.is_demo
                 order by x.ts desc, x.created_at desc
                 offset greatest(c_max_rows_per_user - v_count, 0))
        || array(select x.id from public.events x
                 where x.is_demo
                 order by x.created_at desc
                 offset c_max_demo_rows - v_count
                 limit 100);
  v_old := array(select ev.id from public.events ev
                 where ev.id = any (v_old)
                 for update skip locked);
  delete from public.events where id = any (v_old);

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

-- Same as 20261224000000_retention, in batches.
create or replace function public.purge_demo_data()
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_old uuid[];
begin
  -- Skipping locked rows: never waits for (nor deadlocks with) the cleanup of a running simulation.
  loop
    v_old := array(select ev.id from public.events ev
                   where ev.is_demo and ev.created_at < now() - interval '24 hours'
                   limit 1000
                   for update skip locked);
    exit when cardinality(v_old) = 0;
    delete from public.events where id = any (v_old);
  end loop;
  loop
    v_old := array(select al.id from public.alerts al
                   where al.is_demo and al.created_at < now() - interval '24 hours'
                   limit 1000
                   for update skip locked);
    exit when cardinality(v_old) = 0;
    delete from public.alerts where id = any (v_old);
  end loop;
end;
$$;
