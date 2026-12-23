-- M5.1: aggregates for the Overview page.
-- SECURITY INVOKER: RLS filters the rows, so the function cannot return another user's data.

-- The window is the current (partial) bucket plus the previous ones, aligned to UTC. Totals
-- cover exactly the buckets of the series. Events are placed by `ts`, alerts by `created_at`.
create function public.overview_stats(p_range text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  c_origin constant timestamptz := '2000-01-01 00:00:00+00';
  c_top    constant integer := 5;
  v_step    interval;
  v_buckets integer;
  v_from    timestamptz;
  v_to      timestamptz; -- exclusive
  v_result  jsonb;
begin
  case p_range
    when '1h'  then v_step := interval '2 minutes'; v_buckets := 30;
    when '24h' then v_step := interval '1 hour';    v_buckets := 24;
    when '7d'  then v_step := interval '6 hours';   v_buckets := 28;
    else raise exception 'invalid range' using errcode = '22023';
  end case;
  v_to   := date_bin(v_step, now(), c_origin) + v_step;
  v_from := v_to - v_buckets * v_step;

  -- One pass over the events for both groupings.
  with ev as materialized (
    select grouping(e.src_ip) = 0 as by_ip,
           date_bin(v_step, e.ts, c_origin) as bucket,
           e.severity,
           e.src_ip,
           count(*) as n,
           count(*) filter (where e.outcome in ('failure', 'deny')) as failed
    from public.events e
    where e.ts >= v_from and e.ts < v_to
    group by grouping sets ((date_bin(v_step, e.ts, c_origin), e.severity), (e.src_ip))
  ),
  al as materialized (
    select a.rule_id, count(*) as n, count(*) filter (where a.severity = 'critical') as critical
    from public.alerts a
    where a.created_at >= v_from and a.created_at < v_to
    group by a.rule_id
  ),
  series as (
    select b.t,
           coalesce(sum(ev.n) filter (where ev.severity = 'info'), 0)     as info,
           coalesce(sum(ev.n) filter (where ev.severity = 'low'), 0)      as low,
           coalesce(sum(ev.n) filter (where ev.severity = 'medium'), 0)   as medium,
           coalesce(sum(ev.n) filter (where ev.severity = 'high'), 0)     as high,
           coalesce(sum(ev.n) filter (where ev.severity = 'critical'), 0) as critical
    from generate_series(v_from, v_to - v_step, v_step) as b(t)
    left join ev on not ev.by_ip and ev.bucket = b.t
    group by b.t
  ),
  top_ips as (
    select host(ev.src_ip) as ip, ev.n
    from ev
    where ev.by_ip and ev.src_ip is not null
    order by ev.n desc, ev.src_ip
    limit c_top
  )
  select jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'totals', jsonb_build_object(
      'events', (select coalesce(sum(ev.n), 0) from ev where not ev.by_ip),
      'failed', (select coalesce(sum(ev.failed), 0) from ev where not ev.by_ip),
      'alerts', (select coalesce(sum(al.n), 0) from al),
      'critical_alerts', (select coalesce(sum(al.critical), 0) from al)
    ),
    'series', (select jsonb_agg(to_jsonb(s) order by s.t) from series s),
    'alerts_by_rule', (
      select coalesce(
        jsonb_agg(jsonb_build_object('rule_id', al.rule_id, 'count', al.n)
                  order by al.n desc, al.rule_id), '[]'::jsonb)
      from al
    ),
    'top_ips', (
      select coalesce(
        jsonb_agg(jsonb_build_object('ip', t.ip, 'count', t.n) order by t.n desc, t.ip::inet),
        '[]'::jsonb)
      from top_ips t
    )
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.overview_stats(text) from public, anon, service_role;
grant execute on function public.overview_stats(text) to authenticated;
