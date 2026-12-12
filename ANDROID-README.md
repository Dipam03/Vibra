# Vibra for Android — Vite/React + Capacitor 8

Package: **com.dipam03.vibra**. This is an **Android application** containing the bundled Vibra React interface, rather than a browser install shortcut. It uses the same **Vibra Social** Supabase backend as the website (`azkkitaakozolkwwjyqn`).

## Download

See the **Actions > Build Vibra Android APK** run on the `android-app` branch and download the **Vibra-Android-debug-APK** artifact. If the Release upload succeeds, a public APK is available on the repository's Releases page.

This is a **debug-signed test APK**, not a production-signed Google Play release. Debug signing may change between CI runs; if updating fails, uninstall the old debug build first (which clears local app session data).

## Build from source

Requirements: Node.js 22+, Android Studio / Android SDK, JDK 21.

```sh
npm install
VIBRA_ANDROID=1 npm run build
npx cap add android
python3 scripts/prepare-native-android.py
npx cap sync android
cd android
./gradlew assembleDebug
```

The APK is at `android/app/build/outputs/apk/debug/app-debug.apk`. Open the generated `android/` folder in Android Studio if you want to customize or produce a signed release AAB.

## Feature parity

Existing React/Supabase Home, Feed, Reels, Stories, Posts, Comments, Likes, Shares, Profiles, Messages and unique Reel Views are retained. Native Back uses Home navigation and scrolling to top first. Media file selection works through the native Android WebView chooser. Access to internet is required for Supabase feed and uploads.

## Supabase Auth configuration (required)

Go to https://supabase.com/dashboard/project/azkkitaakozolkwwjyqn/auth/url-configuration

- Site URL: `https://vibra-tawny.vercel.app/` (NOT `http://localhost:3000`)
- Redirect URLs:
  - `https://vibra-tawny.vercel.app/`
  - `https://dipam03.github.io/Vibra/`
  - `vibra://auth` (needed for native Google OAuth)

Enable Google provider and configure its OAuth client in Supabase if you want Google Sign-In. In the Android app Google uses an external Chrome Custom Tab and PKCE deep link back into Vibra; it does not use Google's blocked embedded WebView sign-in.

Email confirmation uses the public Vercel website redirect. After confirming in Chrome, return to the Android app and log in with email/password. Existing `localhost:3000` confirmation links must be replaced by a newly requested email **after updating the Supabase server-side Site URL**. Neither React nor Capacitor can override Supabase's server default.

## Privacy / security

Only the public Supabase publishable key is bundled in the APK (never a service-role key). Supabase RLS remains the authorization boundary. The Android app requires network access but not background location, SMS, contacts or microphone access. Android debug APK is not suitable for Play Store distribution. Do not add release keystores to Git.

## Development boundaries

This is a Capacitor-hybrid app preserving existing web code, not a separately rewritten Kotlin or React Native interface. Interactive camera/video permissions, Google OAuth provider enablement, real-device media/notifications, and Play signing must be validated on an Android phone before public launch.
