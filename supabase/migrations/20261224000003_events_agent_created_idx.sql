-- M6.5: the quota alert counts the events that an agent sent today, inside the ingest transaction.
-- With an index on the agent alone, that reads every retained event of the agent (up to 30 days).
-- The new index also serves the foreign key, so it replaces the old one.
create index events_agent_created_idx on public.events (agent_id, created_at) where agent_id is not null;
drop index public.events_agent_idx;
