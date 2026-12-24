-- Tests of migrations 20261224000000_retention and 20261224000001_retention_review_fixes that need to backdate rows, which no API role can do.
-- Run the whole file in the SQL Editor of the TEST project. Everything is rolled back.
-- Success: one row saying "retention: all checks passed". Any failure is an error.
begin;

create function pg_temp.check_that(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAILED: %', what; end if;
end;
$$;

do $$
declare
  member  uuid := gen_random_uuid();
  idle    uuid := gen_random_uuid(); -- anonymous, 31 days old
  recent  uuid := gen_random_uuid(); -- anonymous, 29 days old
  active  uuid := gen_random_uuid(); -- anonymous, 31 days old, simulated an hour ago
  looking uuid := gen_random_uuid(); -- anonymous, 31 days old, no events but the page is open
  agent   uuid := gen_random_uuid();
  event   jsonb := jsonb_build_object('event_id', gen_random_uuid(), 'ts', now(), 'source', 'system',
    'category', 'test', 'severity', 'info', 'action', 'test', 'outcome', 'success');
  used    integer;
  code    text;
  left_   text[];
begin
  insert into auth.users (id, email, is_anonymous, created_at) values
    (member, member || '@example.com', false, now() - interval '400 days'),
    (idle,   null, true, now() - interval '31 days'),
    (recent, null, true, now() - interval '29 days'),
    (active, null, true, now() - interval '31 days'),
    (looking, null, true, now() - interval '31 days');
  insert into auth.sessions (id, user_id, created_at, updated_at, refreshed_at) values
    (gen_random_uuid(), idle,    now() - interval '31 days', now(), (now() - interval '2 days') at time zone 'utc'),
    (gen_random_uuid(), looking, now() - interval '31 days', now(), (now() - interval '2 hours') at time zone 'utc');
  insert into public.agents (id, owner_id, name, token_hash, token_prefix)
  values (agent, member, 'retention', encode(sha256(agent::text::bytea), 'hex'), 'msoc_test');

  insert into public.events (owner_id, ts, source, category, severity, action, outcome, message, is_demo, created_at)
  select o, now(), 'system', 'test', 'info', 'test', 'success', m, d, now() - age
  from (values
    (member, 'real 31d', false, interval '31 days'), (member, 'real 29d', false, interval '29 days'),
    (active, 'demo 25h', true,  interval '25 hours'), (active, 'demo 1h', true, interval '1 hour')
  ) x(o, m, d, age);
  insert into public.alerts (owner_id, rule_id, severity, subject, window_start, event_count, first_seen,
    last_seen, is_demo, created_at)
  select o, 'port_scan', 'medium', s, now(), 8, now(), now(), d, now() - age
  from (values
    (member, 'real 91d', false, interval '91 days'), (member, 'real 89d', false, interval '89 days'),
    (active, 'demo 25h', true,  interval '25 hours'), (active, 'demo 1h', true, interval '1 hour')
  ) x(o, s, d, age);

  perform public.purge_demo_data();
  select array_agg(message order by message) into left_ from public.events where owner_id in (member, active);
  perform pg_temp.check_that(left_ = array['demo 1h', 'real 29d', 'real 31d'], 'demo purge, events: ' || left_::text);
  select array_agg(subject order by subject) into left_ from public.alerts where owner_id in (member, active);
  perform pg_temp.check_that(left_ = array['demo 1h', 'real 89d', 'real 91d'], 'demo purge, alerts: ' || left_::text);

  perform public.purge_old_data();
  select array_agg(message order by message) into left_ from public.events where owner_id in (member, active);
  perform pg_temp.check_that(left_ = array['demo 1h', 'real 29d'], 'old purge, events: ' || left_::text);
  select array_agg(subject order by subject) into left_ from public.alerts where owner_id in (member, active);
  perform pg_temp.check_that(left_ = array['demo 1h', 'real 89d'], 'old purge, alerts: ' || left_::text);
  perform public.purge_idle_visitors();
  perform pg_temp.check_that(not exists (select 1 from auth.users where id = idle), 'idle anonymous user deleted');
  perform pg_temp.check_that((select count(*) = 4 from auth.users where id in (member, recent, active, looking)),
    'member, recent, active and looking users kept');

  -- Quota: a new UTC day starts from zero.
  insert into public.rate_limits values ('ingest-day:' || agent, now() - interval '2 days', 100000000);
  perform pg_temp.check_that(public.ingest_events(agent, jsonb_build_array(event)) = 1, 'quota resets daily');
  select calls into used from public.rate_limits where key = 'ingest-day:' || agent;
  perform pg_temp.check_that(used between 301 and 1000, 'one event charged: ' || used);
  -- A duplicate is not charged.
  perform public.ingest_events(agent, jsonb_build_array(event));
  perform pg_temp.check_that((select calls = used from public.rate_limits where key = 'ingest-day:' || agent),
    'duplicates are free');
  perform pg_temp.check_that(not exists (select 1 from public.alerts where rule_id = 'ingest_quota_reached' and owner_id = member),
    'no alert below the quota');
  -- The batch that crosses the quota is stored and raises the alert.
  update public.agents set daily_quota_bytes = used + 1 where id = agent;
  perform public.ingest_events(agent, jsonb_build_array(event || jsonb_build_object('event_id', gen_random_uuid())));
  begin
    perform public.ingest_events(agent, jsonb_build_array(event || jsonb_build_object('event_id', gen_random_uuid())));
  exception when others then code := sqlstate;
  end;
  perform pg_temp.check_that(code = '54000', 'over quota is refused');
  perform pg_temp.check_that((select count(*) = 1 and max(event_count) = 2 and max(subject) like 'retention (%)' and not bool_or(is_demo)
    from public.alerts where rule_id = 'ingest_quota_reached' and owner_id = member), 'one alert when the quota is reached');

  perform pg_temp.check_that((select count(*) = 4 from cron.job where jobname in ('minisoc-purge-demo', 'minisoc-purge-old',
    'minisoc-purge-visitors', 'minisoc-purge-cron-log')), 'all jobs scheduled');
end;
$$;

select 'retention: all checks passed' as result;
rollback;
