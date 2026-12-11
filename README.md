# Vibra v4.1 — Auth recovery patch

See **DEPLOY-VIBRA.md** for the new setup, GitHub deployment and login-fix notes.

# Vibra v4.0 — Vite + React migration

This is the Vite + React **feature-preserving migration of Vibra v3.9**. It works with the **existing Supabase Vibra project**, retaining account IDs, posts, likes, follow requests, DMs, reels, stories, privacy settings and media storage. Your existing Postgres tables remain unchanged.

> **Architecture disclosure:** This is an *incremental React migration*, not a rewrite of every social feature into JSX/hooks. React now owns the application root, responsive shell, header, bottom navigation, route components and rendering. The existing v3.9 HTML-generating controller is preserved in `src/legacy/social-engine.js` so that its 100+ integrated actions, Supabase API calls, Reels playback logic, stories and messaging remain available. Feature-screen bodies currently render trusted templates through React until rewritten into fully native components. The migration is designed not to lose existing capabilities.

## 1. Supabase configuration (required)

**IMPORTANT: Before replacing your old GitHub files, save a copy of the existing working `config.js`.** Put its real values into the new `public/config.js`:

```js
window.VIBRA_CONFIG = {
  supabaseUrl: 'https://YOUR-SUPABASE-PROJECT.supabase.co',
  supabasePublishableKey: 'YOUR-PUBLISHABLE-OR-ANON-KEY'
};
```

Alternatively supply `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from a local `.env` file (copy `.env.example`). Build-time `VITE_` values are public to browsers. **Never use a service_role key, project secret, or password in browser code.**

Do not run the old schema creation SQL against your existing project. This conversion does not require new SQL. The existing v3.7 watch-progress, v3.8 reel views, messaging and privacy tables should still be present.

## 2. Local development

Install **Node 22.12+** and run:

```bash
npm install
npm run check
npm run dev
```

Then open the URL displayed by Vite (typically `http://localhost:5173/Vibra/`). The Vite `base` is `/Vibra/`, matching the real GitHub Pages project.

Production build:

```bash
npm run build
npm run preview
```

Output is `dist/`. You cannot serve JSX directly with GitHub Pages, so **do not upload just `src/` and expect Pages to work without a build step**.

## 3. Deploy to your existing URL

The repository name and public URL remain **`dipam03/Vibra`** and **https://dipam03.github.io/Vibra/**.

1. Save your current `config.js`.
2. Extract this ZIP **including the hidden `.github/workflows/deploy.yml`**.
3. Put your working Supabase values in `public/config.js` (the ZIP contains placeholders).
4. Upload **all project files and folders** to the *root of the `Vibra` repository*, not a nested folder. Commit to branch `main`.
5. Open GitHub **Settings → Pages → Build and deployment → Source: GitHub Actions** (not “Deploy from a branch”).
6. Open GitHub **Actions** and confirm “Deploy Vibra React to GitHub Pages” completed successfully.
7. Reload the PWA; if it still serves an old build, use `/Vibra/install-check.html` to repair the old service-worker cache.

The included workflow runs `npm install`, `npm run check`, `npm run build`, and deploys only `dist`.

## 4. Project layout

```text
Vibra/
  .github/workflows/deploy.yml  GitHub Pages auto-build and deploy
  index.html                    Vite HTML entry
  package.json                  Pinned React/Vite/Supabase dependencies
  vite.config.js                GitHub Pages base /Vibra/
  public/config.js              Supabase public config — copy your old values
  public/manifest.json          PWA manifest and icons
  public/sw.js                  Offline-first static shell worker
  public/pwa.js                 Install prompt, fallback instructions, installed-state hide
  public/icon-*.png             PWA icons
  public/install-check.html     Install diagnostics
  src/main.jsx                  React entrypoint
  src/App.jsx                   React bridge and app state
  src/components/ReactChrome.jsx React header & bottom navigation
  src/components/Screens.jsx   React page slots
  src/legacy/social-engine.js  Preserved existing social features & Supabase flows
  src/styles.css               Existing Vibra styling
  src/react.css                React layout adapters
```

## 5. Feature preservation

- Account signup/login, Google OAuth and switch account.
- Home feed, private profiles, follows, mutual-follow chat auto approval.
- Comments/replies, `@mentions`, likes, saves and share.
- Stories, story likes/views, editing/deletion.
- Video Reels (pause/play with sound, fullscreen, overlay actions), tags, recommendations, resume, unique views.
- Private DMs, requests, read receipts, attachments, reel sharing.
- Notifications, verification badges, insights, search, theme settings.
- PWA installation, installed-state hiding, back navigation, bottom navigation.

These are **ported from the previous working controller**. They have not been individually revalidated against your live production accounts after conversion. Use two test accounts to verify auth, uploads, DMs and reel sharing before replacing a live community build.

## 6. Important limitations / troubleshooting

- Chrome/Android decides when it offers native install; iOS Safari requires Add to Home Screen.
- Mobile browsers can block *unmuted* autoplay. The Reel remains unmuted but may need one user tap to start.
- The `public/config.js` placeholder must be replaced or the app will show configuration instructions.
- GitHub Pages cannot execute Node; the GitHub Action builds React to static files. If the Actions workflow fails, inspect that run's logs.
- `npm install` requires registry access. If your machine is offline, connect to the internet to install dependencies.
- The existing app uses Supabase Row Level Security. Do not disable RLS to fix frontend errors.
- The old controller contains imperative DOM event handling; converting each feature screen to hook-based React is future cleanup, not a claim of this package.
