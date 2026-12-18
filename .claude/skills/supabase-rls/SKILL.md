---
name: supabase-rls
description: Use when creating or changing Supabase migrations, RLS policies, SECURITY DEFINER functions or Realtime publications in MiniSOC.
---

# Supabase migrations & RLS checklist

Migrations live in `supabase/migrations/<timestamp>_<name>.sql`; never edit an applied one — add a new one.

## Every new table
1. `alter table ... enable row level security;` in the same migration.
2. `revoke all on table ... from anon, authenticated;` then grant only what is needed (usually `select` to `authenticated`).
3. Policies use `(select auth.uid())` (cached per statement), target `to authenticated`, never `to public`.
4. CHECK constraints bound every text length, enum and jsonb size.
5. Index the columns used by policies (`owner_id`).
6. Add an integration test with two distinct users proving isolation (`tests/integration/`).

## Every SECURITY DEFINER function
- `set search_path = ''` and fully qualify all objects (`public.x`, `auth.uid()`).
- `revoke all ... from public, anon;` then `grant execute ... to authenticated` only if needed.
- Validate caller (`auth.uid()` not null, role/claim), input shape and size; enforce quotas inside.
- Derive ownership from `auth.uid()`; never accept `owner_id` from the caller.

## Realtime
- Add table to `supabase_realtime` publication in a migration.
- Subscribers get only rows their SELECT policy allows; still filter client-side by `owner_id` to cut traffic.

## Never
Service-role key in client code or repo; `using (true)` policies; policies on `anon` for private data.
