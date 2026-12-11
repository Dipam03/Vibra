-- Optional profile recovery for the EXISTING Vibra Supabase project only.
-- Run ONLY if sign-in succeeds but profile creation fails with RLS/42501.
-- This does not delete or overwrite existing profiles or auth users.

alter table public.profiles enable row level security;
grant select on public.profiles to authenticated;
grant insert (id, username, display_name) on public.profiles to authenticated;

drop policy if exists "vibra profiles create own auth account" on public.profiles;
create policy "vibra profiles create own auth account"
 on public.profiles for insert to authenticated
 with check (id = (select auth.uid()));

notify pgrst, 'reload schema';
