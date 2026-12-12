do $$
begin
  if exists (select 1 from cron.job where jobname = 'vibra-push-dispatch-v44') then
    perform cron.unschedule('vibra-push-dispatch-v44');
  end if;
end $$;
select cron.schedule(
  'vibra-push-dispatch-v44', '* * * * *',
  $job$
  select net.http_post(
    url := 'https://azkkitaakozolkwwjyqn.supabase.co/functions/v1/vibra-push-dispatch',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-vibra-push-secret',
      (select decrypted_secret from vault.decrypted_secrets
        where name = 'vibra_push_dispatch_secret' limit 1)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  );
  $job$
);