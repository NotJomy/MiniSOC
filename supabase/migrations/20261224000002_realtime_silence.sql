-- M6.5: a listener with the public key alone must not learn when rows are inserted.
-- Realtime answers subscribers whose role cannot select any column with an empty "Error 401"
-- message per row, which reveals the moment of every event and alert of every user. If the role can
-- select the key, Realtime evaluates RLS instead, and stays silent for rows it does not allow.
-- There is no policy for anon on these tables, so it still reads nothing.
grant select (id) on table public.events, public.alerts to anon;
