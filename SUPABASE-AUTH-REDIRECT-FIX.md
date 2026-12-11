# Fix Vibra confirmation links pointing to localhost:3000

Production application: https://vibra-tawny.vercel.app/
Supabase project: azkkitaakozolkwwjyqn (Vibra Social)

This repo now passes the canonical production URL explicitly for:
- `auth.signUp({ options: { emailRedirectTo } })`
- `auth.resetPasswordForEmail({ redirectTo })`
- `auth.signInWithOAuth({ options: { redirectTo } })`

**Required one-time Supabase Auth server configuration** (cannot be changed by this app's browser code):

1. Open https://supabase.com/dashboard/project/azkkitaakozolkwwjyqn/auth/url-configuration
2. Set **Site URL** to `https://vibra-tawny.vercel.app/` (replace `http://localhost:3000`).
3. In **Redirect URLs**, add **exactly**:
   - `https://vibra-tawny.vercel.app/`
   - `https://dipam03.github.io/Vibra/`
4. Save changes.
5. If a custom email template hardcodes `{{ .SiteURL }}` in the confirm link, either use Supabase's official `{{ .ConfirmationURL }}` link or verify that `{{ .RedirectTo }}` is used appropriately, as documented at https://supabase.com/docs/guides/auth/redirect-urls. Do **not** manually assemble verification links with exposed tokens or unvalidated redirect URLs.
6. Request a **new** confirmation/reset email. A previously received link may contain the old destination and may be expired or single-use.

**Don't disable email confirmation as a workaround.** A frontend deploy alone cannot change Supabase's Auth Site URL. Google provider also requires separate OAuth configuration if Google sign-in is desired.

Verify: submit a new sign-up on Vercel, open the new confirmation email, follow its verification URL, and ensure the browser lands on `https://vibra-tawny.vercel.app/` with no localhost redirect.
