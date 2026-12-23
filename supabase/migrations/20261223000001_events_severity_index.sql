-- M5.1: history filtered by severity (measured with scripts/sql/explain-history.sql, results in
-- docs/DATABASE.md). Without it, looking for a rare severity reads every event of the owner.
-- A smaller partial index on high/critical was rejected: the API sends the severity as a query
-- parameter, and a generic plan cannot prove that a parameter matches the index predicate.
create index events_owner_severity_ts_idx
  on public.events (owner_id, severity, ts desc, id desc);
