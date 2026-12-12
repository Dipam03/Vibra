# Vibra Android v4.4 — push notifications

Current state: Android and Supabase integration code is installed. **Remote FCM delivery does not work until a Firebase project is connected and server credentials are configured.** Do not claim the background notifications are live before a real-device test.

## Android application

The existing Vibra Android app is a Capacitor native container around React.
- Android application ID: `com.dipam03.vibra`
- Supabase project: `azkkitaakozolkwwjyqn` (Vibra Social)
- Device tokens: `public.push_devices` (RLS: owner only).
- User toggles: `public.push_preferences` (RLS: owner only).
- Delivery queue: `public.push_dispatch_queue` (no client access).
- Edge function: `vibra-push-dispatch` (deployed; fails closed without credentials).

The database trigger on `public.notifications` queues Like, Comment, Follow, Follow Request, Follow Accept and Message events. Tapping a push checks that the signed-in user owns the notification, then opens the corresponding Chat, Post or Profile.

## One-time Firebase connection needed

1. Open https://console.firebase.google.com/ and create/select a Firebase project owned by you.
2. Register an **Android** app with exact package `com.dipam03.vibra`. Enable Firebase Cloud Messaging HTTP v1 API.
3. Download **google-services.json** for that Android app. Base64-encode the exact file (no newline):
   `base64 -w 0 google-services.json`
4. In GitHub https://github.com/Dipam03/Vibra/settings/secrets/actions create an Actions secret named `VIBRA_FIREBASE_GOOGLE_SERVICES_JSON_BASE64` containing that base64 value. Do not commit service account private keys to the repo.
5. In Firebase Project Settings > Service Accounts generate a **server service account JSON** with FCM sending permission. **This is different from google-services.json.** Do not paste it in public chat or GitHub.
6. Open https://supabase.com/dashboard/project/azkkitaakozolkwwjyqn/functions and set these Edge Function secrets:
   - `FIREBASE_SERVICE_ACCOUNT_JSON` = raw private JSON service account, server-side only.
   - `PUSH_DISPATCH_SECRET` = an independent random secret (e.g., use `openssl rand -hex 32`) for authenticating a dispatcher invocation.
7. Create the **same** `PUSH_DISPATCH_SECRET` value in Supabase Vault with secret name `vibra_push_dispatch_secret`. Vault is a server-only store, not a browser app config.

## Schedule sending from Supabase (after secrets exist)

On your Supabase project, enable `pg_cron` and `pg_net` extensions. In Supabase SQL editor, the following server-only SQL creates a once-per-minute job (use dashboard Cron if preferred):

```sql
select cron.schedule(
  'vibra-push-dispatch-v44',
  '* * * * *',
  $cron$
  select net.http_post(
    url := 'https://azkkitaakozolkwwjyqn.supabase.co/functions/v1/vibra-push-dispatch',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-vibra-push-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'vibra_push_dispatch_secret')
    ),
    body := '{}'::jsonb
  );
  $cron$
);
```

Only do this after the credentials are set. Otherwise each scheduled call returns HTTP 503 and does not send any notification. The function verifies the secret with SHA-256 constant-time comparison, obtains a short-lived OAuth access token from Firebase, and sends through FCM HTTP v1. No secret is included in Android app or web sources.

## Build a working Android push APK

The Android GitHub Actions workflow uses the GitHub secret to enable FCM and copies `google-services.json` into Android native build files without committing it. Rerun **Build Vibra Android APK** on branch `android-push-v4-4` after setting the secret. The resulting APK must be tested on an Android phone with Google Play services and notification permission granted. Without the secret, the APK can still compile for testing other Vibra features, but Android push is disabled.

## Auth and deep links

Google OAuth requires `vibra://auth` in Supabase Auth Redirect URLs. Confirmation emails use `https://vibra-tawny.vercel.app/`. Set the Site URL to that actual site, not localhost.

## Tests before public release

- Android 13+ permission prompt appears when user enables notifications.
- Signed-in user receives new-message notification while Vibra is backgrounded and terminated.
- Following, Like, Comment, Follow Request notifications arrive within a reasonable time.
- Turning a category off prevents new delivery.
- Pressing a message notification opens that exact conversation; post and follow alerts route to owner-verified content.
- Logging out unregisters the device from that account.
- No service-role key or Firebase service-account key is present in APK sources.
- Android build needs production signing / Play Store AAB before store release.
