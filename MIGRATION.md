# Migration implementation notes

The core objective was to **avoid losing already-working Vibra functions** during a framework switch.

- React 19 owns the app root through `createRoot()` and synchronously commits snapshots from the preserved controller.
- `SocialApp`, `TopHeader`, `BottomNav`, `Screen` and route components are real React components.
- Feature screens use trusted legacy HTML strings as a temporary rendering adapter (`dangerouslySetInnerHTML`). User-provided text is escaped in the existing controller. Do not pass arbitrary external HTML into these components.
- `src/legacy/social-engine.js` keeps the original `document` event handlers, Supabase client actions, video observers, storage/media links and navigation state. `flushSync` makes sure React commits before these observers access the DOM.
- No new Supabase tables or migrations are introduced in this Vite conversion.

**What is not done:** This is not a complete decomposition of every feature into React hooks, reducers, and individual JSX components. Rewriting the entire 132 KB feature engine would need extensive account-level regression testing and should be done in planned stages.
