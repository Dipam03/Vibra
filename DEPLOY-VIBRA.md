# Vibra v4.1 React — login fixes and GitHub Pages

Target repository: https://github.com/dipam03/Vibra
Site: https://dipam03.github.io/Vibra/

## Deployment state
This archive is **NOT** a deployment. An authorized GitHub repository commit and a successful Pages build are still required.

## Pre-deploy checklist
1. Back up the repository and its working `config.js` (Supabase project URL and **publishable/anon** key only).
2. Extract the package and upload the **contents** (including hidden `.github/workflows/deploy.yml`) to the root of `dipam03/Vibra` on branch `main`.
3. If the old `config.js` remains in the repository root, the included GitHub Action copies it to `public/config.js` before building. Otherwise replace placeholders in `public/config.js`, or add repository **Variables** named `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (both browser-public).
4. GitHub repo Settings → Pages → Build and deployment → select **GitHub Actions**.
5. Actions → "Deploy Vibra React to GitHub Pages" must finish successfully. The build output `dist/` is deployed to `/Vibra/`.
6. Check Supabase Auth → URL Configuration: Site URL `https://dipam03.github.io/Vibra/` and Redirect URL `https://dipam03.github.io/Vibra/**` (or exact `/Vibra/`). Google OAuth must be enabled and have the Supabase callback URI configured in Google Cloud.
7. On the Android PWA, close and relaunch; if old app stays cached, use `/Vibra/install-check.html` to repair caches.

## Login changes
- Session restoration validates `getUser()` after `getSession()`.
- Profile recovery handles accounts missing a row in `profiles`; required RLS-safe policy is included as **optional** SQL if the current Supabase project lacks it.
- Google sign-in, email confirmation and password-reset redirect back to `/Vibra/`.
- Auth errors show informative messages; no service-role secret is placed in the browser.
- A notification/reel-watch fetch outage no longer breaks the whole login process.
- Users already registered in the original Supabase project retain their existing account data if the original URL and public key are configured.

## Limitations
The package preserves the legacy social-feature controller inside a React shell. A full rewriting of every screen into independent React hooks/components was not performed. The build was not run against npm registry in this environment (offline), and the live GitHub site / signed-in accounts were not end-to-end tested. Do **not** run the optional SQL against another Supabase project.
