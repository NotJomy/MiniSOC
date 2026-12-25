-- Query plans of the attack shown in the Overview (fetchAttackEvents in src/data/events.ts).
-- Run the whole file in a local Postgres with the migrations applied, or in the Supabase SQL Editor
-- of the TEST project. Takes a few seconds.
--
-- Everything happens inside a block that is always rolled back: the temporary user and its events
-- are never committed. Only the collected plans survive. While it runs, writes to events wait.
-- Each query runs with parameters, as the API sends it, under both kinds of plan: Postgres may
-- choose either for a prepared statement.
-- Afterwards run `vacuum analyze public.events;` on its own to free the space.

create or replace function pg_temp.explain_attack()
returns table (query text, plan_kind text, ms numeric, plan text)
language plpgsql
as $fn$
declare
  a uuid := gen_random_uuid();
  t0 timestamptz := date_trunc('second', now()) - interval '1 hour';
  names constant text[] := array[
    'small attack: 16 events',
    'flood: 40,000 failed logins',
    'worst case: 40,000 allowed events, 16 failures'
  ];
  ips constant text[] := array['203.0.113.1', '203.0.113.2', '203.0.113.3'];
  kinds constant text[] := array['force_custom_plan', 'force_generic_plan'];
  line text;
  out_query text[] := '{}';
  out_kind  text[] := '{}';
  out_plan  text[] := '{}';
begin
  begin
    insert into auth.users (id, email) values (a, a || '@example.com');

    -- 20,000 events of everybody else, then the three attacks, all within the same 10 minutes.
    insert into public.events (owner_id, ts, source, category, severity, action, outcome, src_ip, user_name, metadata)
    select a, t0 + (i % 600) * interval '1 second', 'auth', 'login', 'low', 'login_attempt', 'success',
           ('198.51.100.' || i % 250)::inet, 'user' || i % 50, '{}'::jsonb
    from generate_series(1, 20000) i
    union all
    select a, t0 + i * interval '1 second', 'auth', 'login', 'medium', 'login_attempt', 'failure',
           ips[1]::inet, 'admin', '{}'
    from generate_series(1, 16) i
    union all
    select a, t0 + (i % 600) * interval '1 second', 'auth', 'login', 'medium', 'login_attempt', 'failure',
           ips[2]::inet, 'admin', '{}'
    from generate_series(1, 40000) i
    union all
    select a, t0 + (i % 600) * interval '1 second', 'firewall', 'network', 'info', 'connection',
           case when i % 2500 = 0 then 'deny' else 'allow' end,
           ips[3]::inet, null, '{"dst_port": 443}'
    from generate_series(1, 40000) i;
    analyze public.events;

    -- As the dashboard does: signed-in role, RLS active.
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    execute 'prepare attack_events (inet, timestamptz, timestamptz, int) as
      select id, ts, category, outcome, user_name, metadata->>''dst_port'' as port
      from public.events
      where src_ip = $1 and ts >= $2 and ts <= $3
        and ((category = ''login'' and outcome = ''failure'') or (category = ''network'' and outcome = ''deny''))
      order by ts desc limit $4';

    for k in 1 .. 2 loop
      perform set_config('plan_cache_mode', kinds[k], true);
      for q in 1 .. 3 loop
        line := format('execute attack_events(%L, %L, %L, 501)', ips[q], t0, t0 + interval '15 minutes');
        execute line; -- warm the cache
        out_query := out_query || names[q];
        out_kind  := out_kind || kinds[k];
        out_plan  := out_plan || ''::text;
        for line in execute 'explain (analyze, buffers) ' || line loop
          out_plan[cardinality(out_plan)] := out_plan[cardinality(out_plan)] || line || E'\n';
        end loop;
      end loop;
    end loop;
    execute 'deallocate attack_events';
    perform set_config('role', 'none', true);

    raise exception 'undo' using errcode = 'P0999';
  exception when sqlstate 'P0999' then
    null; -- rolled back; plpgsql variables keep their values
  end;

  return query
    select x.q, x.k, substring(x.p from 'Execution Time: ([0-9.]+)')::numeric, x.p
    from unnest(out_query, out_kind, out_plan) with ordinality as x(q, k, p, n)
    order by x.n;
end;
$fn$;

select * from pg_temp.explain_attack();
