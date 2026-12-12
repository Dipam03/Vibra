# Vibra Android v4.4 — Firebase Cloud Messaging Setup

## Already configured

- Firebase Android client: `vibra-e27e4`, package `com.dipam03.vibra`; public `firebase/google-services.json` embedded in Android debug builds.
- Supabase project: `azkkitaakozolkwwjyqn`.
- RLS: `public.push_devices`, `public.push_preferences`; private `public.push_dispatch_queue`.
- Edge Function: `vibra-push-dispatch` deployed.
- Server auth: `vibra_push_dispatch_secret` generated in encrypted Vault; only `service_role` can invoke `vibra_push_read_dispatch_secret()`.
- `pg_net` and `pg_cron` installed; `vibra-fcm-dispatch-v44` scheduled every minute, but sends a request only when pending queue items exist.
- Latest Android APK: [Vibra Android v4.4](https://github.com/Dipam03/Vibra/releases/download/android-v4.4-beta/Vibra-Android-v4.4-debug.apk).

## Exactly ONE remaining setup action

Because the Firebase Admin SDK *private key* is sensitive, **never** paste it into a public repo, APK source, issue, or chat. A service-account key that has been shared in a chat should be replaced.

1. In Google Cloud/Firebase, create a **fresh service account JSON key** for the service account that can send FCM messages, and delete the earlier shared key.
2. Open Supabase Dashboard → [Edge Function Secrets](https://supabase.com/dashboard/project/azkkitaakozolkwwjyqn/functions/secrets).
3. Click **Add new secret**.
   - **Key:** `FIREBASE_SERVICE_ACCOUNT_JSON`
   - **Value:** the **entire JSON** from the newly generated Firebase service-account key, *not* `google-services.json`. Paste it privately in the Dashboard and save.
4. Do NOT set `PUSH_DISPATCH_SECRET` or `SUPABASE_SERVICE_ROLE_KEY` manually. This project already stores the dispatcher secret in Vault and reads server credentials through Supabase's injected secrets.

Production Edge Function secrets become available immediately without redeploy. The scheduler is already active. It only invokes the dispatcher when there are pending notifications, so no manual cron setup is necessary.

## Verification

1. Install the latest v4.4 APK on an Android phone with Google Play services.
2. Login, open Settings → Android Notifications → enable notifications and Save preferences.
3. Generate a DM or follow notification from another account.
4. Verify on the recipient device with the Vibra app in foreground, background, and terminated states.
5. Check Supabase Edge Functions → `vibra-push-dispatch` → Logs for Firebase authentication/delivery failures. Note that sender delivery does not guarantee device display.

The Android debug APK is not Play Store signed. Before public release, validate device notification permission on Android 13+, token registration/cleanup on logout, all deep-link targets, and create release-signed AAB/APK.

## Security

- Never put `FIREBASE_SERVICE_ACCOUNT_JSON` in Vercel's Vite environment, GitHub commits, browser source, or public file uploads.
- `firebase/google-services.json` is **client** configuration and is not a Firebase Admin service account.
- The scheduled job reads only the random dispatch secret from encrypted Vault; the Edge Function reads the service account from its secret environment.
- If the generated key was shared elsewhere, revoke it in Google Cloud IAM and create a new one directly in the secret settings.
