-- M6b: open/acknowledged alerts. Null means open; existing alerts start open.
-- `authenticated` already has SELECT on the table and no write privilege, which stays so.
-- The publication still sends inserts only (docs/SECURITY.md, silent leaks).
alter table public.alerts add column acknowledged_at timestamptz;

-- The only thing a user can change in an alert, and only in their own. Returns the new value.
create function public.set_alert_acknowledged(p_id uuid, p_acknowledged boolean)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_at  timestamptz;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_id is null or p_acknowledged is null then
    raise exception 'id and acknowledged are required' using errcode = '22023';
  end if;

  -- Acknowledging twice keeps the first time.
  update public.alerts al
  set acknowledged_at = case when p_acknowledged then coalesce(al.acknowledged_at, now()) end
  where al.id = p_id and al.owner_id = v_uid
  returning al.acknowledged_at into v_at;
  -- The same answer for an alert of somebody else as for one that does not exist.
  if not found then
    raise exception 'alert not found' using errcode = 'P0002';
  end if;
  return v_at;
end;
$$;
revoke all on function public.set_alert_acknowledged(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_alert_acknowledged(uuid, boolean) to authenticated;
