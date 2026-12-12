# Vibra Android + Web: Google Sign-In setup

As of December 12, 2026, Vibra Social's public Supabase Auth settings report `external.google = false`. The Android and browser source already contains the Google OAuth client flow; server-side Google provider configuration must be completed to make it work.

## 1. Configure Google OAuth Web Client

- Open Google Cloud Console for the `vibra-e27e4` Google Cloud/Firebase project.
- In **Google Auth Platform**, configure Branding and Audience, and configure consent screen scopes (`openid`, email and profile). If Testing mode, add the test accounts.
- Go to Clients / Credentials -> **Create OAuth client ID** -> **Web application**.
- Authorized redirect URI must contain exactly:
  `https://azkkitaakozolkwwjyqn.supabase.co/auth/v1/callback`
- The Google OAuth Client ID and **Client secret** belong ONLY in Supabase Auth configuration. Do not commit the secret to GitHub or a client app.

**Note:** `google-services.json` and the Firebase Admin SDK service-account JSON are for FCM and **do not** enable Supabase Google sign-in. Supabase needs OAuth Web application credentials.

## 2. Configure Vibra Social in Supabase

Supabase project: `azkkitaakozolkwwjyqn`

- Dashboard -> [Authentication -> Providers](https://supabase.com/dashboard/project/azkkitaakozolkwwjyqn/auth/providers) -> **Google** -> enable; enter Web OAuth Client ID & Secret; save.
- Dashboard -> [Authentication -> URL Configuration](https://supabase.com/dashboard/project/azkkitaakozolkwwjyqn/auth/url-configuration):
  - Site URL: `https://vibra-tawny.vercel.app/`
  - Redirect URL: `https://vibra-tawny.vercel.app/`
  - Redirect URL: `https://dipam03.github.io/Vibra/`
  - Redirect URL: `vibra://auth` (Android deep-link callback, **required**).

## 3. How the app signs in

The React website uses Supabase `signInWithOAuth({provider:'google'})` and redirects to the canonical live website.

The Android Capacitor app uses PKCE with `signInWithOAuth`, `skipBrowserRedirect:true`, launches Google's sign-in page via `@capacitor/browser` (Chrome Custom Tab) instead of an embedded WebView, receives `vibra://auth?code=...` in its Android intent filter, and calls `exchangeCodeForSession(code)` in the application's existing Supabase client.

## 4. Verification

- Verify Google provider shows enabled on Supabase before attempting Google sign-in.
- Try the website first on `https://vibra-tawny.vercel.app/`.
- Then test Google sign-in on a physical Android device with the latest APK; verify the browser returns to Vibra, the user profile appears, and login persists after restart.
- If Google displays `redirect_uri_mismatch`, check the **Google Cloud OAuth Web client redirect URI** above.
- If Supabase says redirect not allowed, check the **Supabase Auth URL Configuration** list above.
- If Google displays `access_denied` in Testing mode, allow the account as a test user in Google Auth Platform Audience.

Do not share Client secrets or Firebase private keys in chat, screenshots, or GitHub.
