# Vibra Android v4.4 FCM — current setup status

## Already configured (12 Dec 2026)

- Firebase Android client project `vibra-e27e4`, package `com.dipam03.vibra`.
- The uploaded Android `google-services.json` has been matched against the exact package and committed to `firebase/google-services.json`. This is **public Android client configuration**. Do not confuse it with a **private service-account key**.
- Android Actions builds now copy that config to `android/app/google-services.json` and enable FCM token registration.
- Supabase project `azkkitaakozolkwwjyqn`: push_devices, push_preferences, push_dispatch_queue, notification enqueue trigger, and Edge Function `vibra-push-dispatch` (active).
- Supabase `pg_cron` and `pg_net` extensions enabled.
- A strong random dispatcher secret exists in Supabase Vault as `vibra_push_dispatch_secret`. **The value is not stored in Git or this document.**

## The owner must now set two Supabase Edge Function secrets

Open https://supabase.com/dashboard/project/azkkitaakozolkwwjyqn/functions/secrets

1. **Key**: `FIREBASE_SERVICE_ACCOUNT_JSON` — **Value**: the complete raw JSON content of the **private Firebase service-account** file for `vibra-e27e4`. The file is generated in Firebase Console > Project Settings > Service accounts > Generate new private key. It has `private_key`, `client_email`, and `project_id`. This is NOT `google-services.json`. Never upload it to GitHub, APK, or chats.
2. **Key**: `PUSH_DISPATCH_SECRET` — **Value**: the existing Supabase Vault secret. Open the Supabase SQL Editor in your own trusted browser and run:
   ```sql
   select decrypted_secret
   from vault.decrypted_secrets
   where name = 'vibra_push_dispatch_secret'
   limit 1;
   ```
   Copy the returned value directly into the Edge Function secret, then close the SQL results. Do not post it in chat or Git.

Save both secrets. Supabase Edge Functions receive new environment secrets without redeployment.

**Supabase automatically injects the server-only admin API key into Edge Functions.** Do not manually add or expose `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_SECRET_KEYS` in public apps.

## Turn on the cron dispatcher AFTER both secrets are saved

I can schedule the job through the connected Supabase app when the user confirms the two secrets have been saved. Alternatively run this SQL once in Supabase SQL Editor:

```sql
select cron.schedule(
  'vibra-fcm-dispatch-v44', '* * * * *',
  $vibra_cron$
  select net.http_post(
    url := 'https://azkkitaakozolkwwjyqn.supabase.co/functions/v1/vibra-push-dispatch',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-vibra-push-secret', (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'vibra_push_dispatch_secret'
        limit 1
      )
    ),
    body := '{}'::jsonb
  );
  $vibra_cron$
);
```

This invokes the secured server-only sender roughly once per minute. It uses the private Firebase service account from the Edge secret to obtain a Google OAuth token and deliver FCM via HTTP v1. Notifications are queued from the existing database triggers.

To inspect the job:

```sql
select jobid, jobname, schedule, active from cron.job where jobname='vibra-fcm-dispatch-v44';
```

To disable push delivery:

```sql
select cron.unschedule('vibra-fcm-dispatch-v44');
```

## Test on a real Android phone

Download the newest APK from https://github.com/Dipam03/Vibra/releases/tag/android-v4.4-beta . Sign in and go to Profile > Settings > Android notifications > Enable on phone. Android 13+ asks for notification permission.

Test receiving a message while the app is backgrounded or closed. Try a like, comment and follow. Tap the alert and verify the destination, then disable a category and verify it stops. Check the Edge Function's logs and the Supabase `push_dispatch_queue` records if delivery fails. A debug APK is not Play-Store-signed and must be tested before public release.

## Separate Auth configuration

Email verification redirect in Supabase Auth > URL Configuration must be `https://vibra-tawny.vercel.app/`, not localhost. Native Google OAuth requires `vibra://auth` as an allowed redirect and an enabled Google provider.
