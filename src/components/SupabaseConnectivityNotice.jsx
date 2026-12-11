import React, { useCallback, useEffect, useState } from 'react';

/** Network errors are not invalid credentials; never clear an existing session. */
export default function SupabaseConnectivityNotice() {
  const endpoint = String(window.VIBRA_CONFIG?.supabaseUrl || '').replace(/\/$/, '');
  const [status, setStatus] = useState('checking');
  const check = useCallback(async () => {
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(endpoint)) return;
    setStatus('checking');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      // An opaque response proves DNS resolution and network reachability;
      // we do not need to read sensitive authentication data.
      await fetch(endpoint + '/auth/v1/health', {
        method: 'GET', mode: 'no-cors', cache: 'no-store', signal: controller.signal
      });
      setStatus('online');
    } catch {
      setStatus('unreachable');
    } finally { clearTimeout(timer); }
  }, [endpoint]);

  useEffect(() => {
    void check();
    const onOnline = () => { void check(); };
    const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [check]);
  if (status !== 'unreachable' || !endpoint) return null;
  const ref = new URL(endpoint).hostname.split('.')[0];
  return (
    <aside role="alert" aria-live="polite" className="vibra-connection-alert">
      <strong>Cannot reach Vibra's Supabase server</strong>
      <span>Login and feed cannot load while the original project's address is unavailable. It may be paused or have a DNS problem. Your session was not deleted.</span>
      <div className="vibra-connection-buttons">
        <button type="button" onClick={() => void check()}>Retry connection</button>
        <a href={`https://supabase.com/dashboard/project/${encodeURIComponent(ref)}`} target="_blank" rel="noopener noreferrer">Check original project</a>
      </div>
    </aside>
  );
}
