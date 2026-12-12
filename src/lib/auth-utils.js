// Browser-safe helpers. Never accept a service-role or secret key on the client.
export const CANONICAL_WEB_URL='https://vibra-tawny.vercel.app/';
export const APP_BASE=import.meta.env?.BASE_URL || '/Vibra/';
export function authRedirectUrl(origin,base=APP_BASE){
  return new URL(base,origin).href;
}
export function normalizePublicConfig(value){
  if(!value || typeof value!=='object')return null;
  const supabaseUrl=String(value.supabaseUrl||'').trim().replace(/\/$/,'');
  const supabasePublishableKey=String(value.supabasePublishableKey||'').trim();
  if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl))return null;
  if(!supabasePublishableKey||/YOUR-|REPLACE|service_role|sb_secret_/i.test(supabasePublishableKey))return null;
  if(!supabasePublishableKey.startsWith('sb_publishable_')){
    try {
      const parts=supabasePublishableKey.split('.');
      if(parts.length!==3)return null;
      const payload=JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/')));
      if(payload.role!=='anon')return null;
    }catch{return null;}
  }
  return {supabaseUrl,supabasePublishableKey};
}
export function sanitizeUsername(raw){
  return String(raw||'').toLowerCase().replace(/[^a-z0-9_]/g,'_').replace(/^_+|_+$/g,'').slice(0,24);
}
export function profileUsernameCandidates(user){
  const id=String(user?.id||'').replace(/-/g,'');
  const preferred=sanitizeUsername(user?.user_metadata?.username);
  const fromEmail=sanitizeUsername(String(user?.email||'').split('@')[0]);
  const fallback='user_'+id.slice(0,12);
  return [...new Set([preferred,fromEmail,fallback,'vibra_'+id.slice(0,10)].filter(v=>v.length>=3))];
}
export function friendlyAuthError(error){
  const message=String(error?.message||error||'Unknown authentication error');
  const code=String(error?.code||'').toLowerCase();
  if(code==='invalid_credentials'||/invalid login credentials/i.test(message))return 'Email or password is incorrect. Check both and try again.';
  if(code==='email_not_confirmed'||/email not confirmed/i.test(message))return 'Your email has not been verified. Open the confirmation link in your inbox, then log in.';
  if(/redirect.*not.*allow|redirect.*not.*permitted|redirect_to.*not.*allowed/i.test(message))return 'The Vibra URL is not in Supabase Auth → URL Configuration → Redirect URLs.';
  if(/provider.*not.*enabled|unsupported provider|google.*disabled/i.test(message))return 'Google sign-in is not enabled in Supabase Authentication → Providers.';
  if(/fetch failed|failed to fetch|networkerror|network request failed/i.test(message))return 'Cannot reach Supabase right now. Check internet access and that your project is active.';
  if(/PGRST204|schema cache|column.*does not exist/i.test(message))return 'Supabase schema and app code are out of sync. Apply the matching database migration and reload its schema cache.';
  if(code==='42501'||/row.level.security|permission denied/i.test(message))return 'Supabase blocked a profile action with database permissions. See the included optional profile-repair SQL.';
  if(/identity.*already|already registered|user already registered/i.test(message))return 'An account already exists for that email. Try logging in or resetting the password.';
  if(/rate limit|too many requests|over_email_send_rate_limit/i.test(message))return 'Too many attempts. Try again later or check your email before requesting another link.';
  return message;
}
