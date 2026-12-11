# Vibra React v4.2 – faster authentication and first feed paint

- Uses Supabase's INITIAL_SESSION / SIGNED_IN event, avoiding a serial startup getSession+getUser sequence.
- If session restoration takes over 5 seconds, shows the login screen rather than an endless spinner. A later valid auth event still restores the signed-in account.
- If a profile request is slow, shows Retry / Sign out rather than an unending progress indicator.
- Home renders without blocking on feed, stories, suggestions, notifications, followers or watch history.
- Loads 18 feed posts first; optionally fetches the next 27 posts after the first view.
- Uses per-host Vite base and a build-time manifest fix: /Vibra/ for GitHub Pages, / for Vercel.
- Existing Supabase URL/publishable key, authentication, accounts, posts, stories, privacy, Reels and messages remain unchanged.

No Supabase schema migration is required. A live sign-in test must be carried out in a normal browser.
