begin;
-- A service-role-only RPC returns one dispatch header key from encrypted Vault.
-- Never make this routine callable by anon or authenticated users.
create or replace function public.vibra_push_dispatch_key()
returns text
language sql stable security definer
set search_path = ''
as $vibra$
  select decrypted_secret
  from vault.decrypted_secrets
  where name = 'vibra_push_dispatch_secret'
  order by created_at desc
  limit 1
$vibra$;
revoke all on function public.vibra_push_dispatch_key() from public, anon, authenticated;
grant execute on function public.vibra_push_dispatch_key() to service_role;
notify pgrst, 'reload schema';
commit;