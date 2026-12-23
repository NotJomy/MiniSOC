-- Query plans of the M5 history and overview queries, before and after each candidate index.
-- Run the whole file in the Supabase SQL Editor (needs migration 20261223000000_overview).
--
-- Everything happens inside a block that is always rolled back: the temporary users, the 120,000
-- events, the alerts and the candidate indexes are never committed (so Realtime never sees them
-- either). Only the collected plans survive. While it runs, writes to events/alerts wait.
-- Step 1 looks good here only because the filters are literals: with query parameters, as the API
-- sends them, a generic plan ignores the partial index.
-- Afterwards run `vacuum analyze public.events, public.alerts;` on its own to free the space.

create or replace function pg_temp.explain_history()
returns table (step text, query text, ms numeric, plan text)
language plpgsql
as $fn$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  steps constant text[] := array[
    '0 baseline',
    '1 partial severity',
    '2 id tiebreak',
    '3 full severity',
    '4 covering'
  ];
  ddl constant text[] := array[
    '',
    'create index cand_events_urgent on public.events (owner_id, ts desc, id desc)
       where severity in (''high'', ''critical'')',
    'create index cand_events_page on public.events (owner_id, ts desc, id desc);
     create index cand_alerts_page on public.alerts (owner_id, created_at desc, id desc)',
    'create index cand_events_severity on public.events (owner_id, severity, ts desc, id desc);
     create index cand_alerts_severity on public.alerts (owner_id, severity, created_at desc, id desc)',
    'create index cand_events_cover on public.events (owner_id, ts) include (severity, outcome, src_ip)'
  ];
  ev constant text := 'select id, ts, source, severity, action, outcome, src_ip, user_name, host, message
    from public.events where ts >= now() - interval ''7 days''';
  al constant text := 'select id, created_at, rule_id, severity, subject, event_count, first_seen, last_seen, user_name
    from public.alerts where created_at >= now() - interval ''7 days''';
  ev_page constant text := ' order by ts desc, id desc limit 51';
  al_page constant text := ' order by created_at desc, id desc limit 51';
  names   text[];
  queries text[];
  c_ts    timestamptz;
  c_id    uuid;
  line    text;
  out_step  text[] := '{}';
  out_query text[] := '{}';
  out_plan  text[] := '{}';
begin
  begin
    perform setseed(0.42);
    insert into auth.users (id, email) values
      (a, a || '@example.com'), (b, b || '@example.com');

    -- 100,000 events for A and 20,000 for B over 7 days, in arrival order, 60 per timestamp.
    insert into public.events
      (owner_id, ts, source, category, severity, action, outcome, src_ip, user_name, host, message)
    select case when i % 6 = 0 then b else a end,
           date_trunc('second', now()) - (120000 - i) / 60 * interval '5 minutes', -- 60 share each ts
           case when r < 0.6 then 'auth' else 'firewall' end,
           'login',
           case when r < 0.001 then 'critical' when r < 0.02 then 'high'
                when r < 0.12 then 'medium' when r < 0.4 then 'low' else 'info' end,
           'login_attempt',
           case when r < 0.3 then 'failure' else 'success' end,
           ('198.51.' || (i % 4) || '.' || (random() * 254)::int)::inet,
           'user' || i % 50, 'web-01', 'Synthetic event for query plans, number ' || i
    from (select i, random() as r from generate_series(1, 120000) i) x;

    insert into public.alerts
      (owner_id, rule_id, severity, subject, window_start, event_count, first_seen, last_seen,
       is_demo, created_at)
    select case when i % 6 = 0 then b else a end,
           case when i % 200 = 0 then 'login_after_brute_force' else 'port_scan' end,
           case when i % 200 = 0 then 'critical' else 'medium' end,
           '198.51.100.7', t, 8, t, t, false, t
    from (select i, now() - (6000 - i) * interval '100 seconds' as t
          from generate_series(1, 6000) i) x;

    analyze public.events;
    analyze public.alerts;

    select e.ts, e.id into c_ts, c_id from public.events e
    where e.owner_id = a order by e.ts desc, e.id desc offset 50000 limit 1;

    names := array['events: first page', 'events: page after 50,000 rows', 'events: critical only',
      'events: no match', 'events: one IP', 'alerts: first page', 'alerts: critical only',
      'overview 24h', 'overview 7d'];
    queries := array[
      ev || ev_page,
      ev || format(' and ts <= %1$L and (ts < %1$L or (ts = %1$L and id < %2$L))', c_ts, c_id) || ev_page,
      ev || ' and severity = ''critical''' || ev_page,
      ev || ' and severity = ''critical'' and source = ''web''' || ev_page,
      ev || ' and src_ip = ''198.51.1.77''' || ev_page,
      al || al_page,
      al || ' and severity = ''critical''' || al_page,
      'select public.overview_stats(''24h'')',
      'select public.overview_stats(''7d'')'
    ];

    for s in 1 .. array_length(steps, 1) loop
      if ddl[s] <> '' then execute ddl[s]; end if;

      -- As the dashboard does: signed-in role, RLS active.
      perform set_config('request.jwt.claims',
        json_build_object('sub', a, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      for q in 1 .. array_length(queries, 1) loop
        execute queries[q]; -- warm the cache
        out_step  := out_step || steps[s];
        out_query := out_query || names[q];
        out_plan  := out_plan || ''::text;
        for line in execute 'explain (analyze, buffers) ' || queries[q] loop
          out_plan[cardinality(out_plan)] := out_plan[cardinality(out_plan)] || line || E'\n';
        end loop;
      end loop;
      perform set_config('role', 'none', true);
    end loop;

    -- Cost of the indexes on disk.
    for line in
      select i.indexrelid::regclass || ' ' || pg_size_pretty(pg_relation_size(i.indexrelid))
      from pg_index i
      where i.indrelid in ('public.events'::regclass, 'public.alerts'::regclass)
      order by i.indrelid, pg_relation_size(i.indexrelid) desc
    loop
      out_step  := out_step || 'index size'::text;
      out_query := out_query || line;
      out_plan  := out_plan || ''::text;
    end loop;

    raise exception 'undo' using errcode = 'P0999';
  exception when sqlstate 'P0999' then
    null; -- rolled back; plpgsql variables keep their values
  end;

  return query
    select x.s, x.q, substring(x.p from 'Execution Time: ([0-9.]+)')::numeric, x.p
    from unnest(out_step, out_query, out_plan) with ordinality as x(s, q, p, n)
    order by x.n;
end;
$fn$;

select * from pg_temp.explain_history();
