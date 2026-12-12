/* Vibra Install v5.1 – runs before Supabase authentication and captures browser prompts. */
(() => {
  'use strict';
  const SCRIPT = document.currentScript?.src || new URL('pwa.js', location.href).href;
  const BASE = new URL('./', SCRIPT);
  const BASE_PATH = BASE.pathname;
  // Native Android build, not a PWA/shortcut. GitHub Releases serves the installable APK.
  const APK_URL = 'https://github.com/Dipam03/Vibra/releases/download/android-v5.1-beta/Vibra-Android-v5.1-debug.apk';
  const URLS = {
    home: BASE.href,
    manifest: new URL('manifest.json?v=4.0', BASE).href,
    worker: new URL('sw.js', BASE).href,
    diagnostics: new URL('install-check.html?v=4.0', BASE).href,
    icon: new URL('icon-192.png', BASE).href
  };
  let installEvent = null;
  let installed = false;
  let swRegistration = null;
  let lastSwError = '';
  let busy = false;
  const ios = () => /iP(?:hone|ad|od)/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = () => /Android/i.test(navigator.userAgent);
  const inAppBrowser = () => /Instagram|FBAN|FBAV|FB_IAB|WhatsApp|Line\/|MicroMessenger|Snapchat|TikTok/i.test(navigator.userAgent);
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const secure = () => isSecureContext && (location.protocol === 'https:' || ['localhost','127.0.0.1','[::1]'].includes(location.hostname));
  // Remember a confirmed install across sessions on the same origin.
  // If Chromium offers a fresh native prompt later, the marker is cleared (e.g. after uninstall).
  try { installed=standalone() || localStorage.getItem('vibra-install-confirmed')==='1'; }
  catch { installed=standalone(); }


  function status() {
    return {
      version: '4.0.0-react', page: location.href, base: BASE_PATH,
      secure: secure(), standalone: standalone() || installed,
      nativePromptReady: !!installEvent,
      serviceWorkerSupported: 'serviceWorker' in navigator,
      workerReady: !!swRegistration?.active,
      serviceWorkerError: lastSwError,
      android: android(), ios: ios(), inAppBrowser: inAppBrowser()
    };
  }
  function hide() { document.querySelector('#vibra-install-sheet')?.remove(); }
  function copyText(str) {
    if (navigator.clipboard?.writeText && window.isSecureContext) return navigator.clipboard.writeText(str);
    const input = document.createElement('textarea'); input.value = str; input.style.position='fixed'; input.style.top='-1000px';
    document.body.append(input); input.select(); document.execCommand('copy'); input.remove(); return Promise.resolve();
  }
  function guide(message) {
    hide();
    const root=document.createElement('div');
    root.id='vibra-install-sheet'; root.className='vibra-install-backdrop';
    const state=status();
    let title='Install Vibra';
    let intro=message || '';
    let steps=[];
    if (state.standalone) {
      title='Vibra is already installed';
      intro=intro || 'You are using the installed web app.';
    } else if (!state.secure) {
      title='Open the live HTTPS website';
      intro=intro || 'This page must use HTTPS for web-app installation.';
      steps=['Open the current HTTPS website on your phone.', 'Tap Install Vibra there.'];
    } else if (state.ios) {
      title='Install Vibra on iPhone';
      intro=intro || 'The Vibra Android APK cannot run on an iPhone. You can add the Vibra website to your iPhone Home Screen instead.';
      steps=['Open the site in Safari.', 'Tap Share (square with an up arrow).','Select Add to Home Screen. If shown, turn on Open as Web App.','Tap Add. Vibra will appear on your home screen.'];
    } else if (state.inAppBrowser) {
      title='Open Vibra in Chrome';
      intro=intro || 'WhatsApp/Instagram in-app browsers usually do not allow PWA installation.';
      steps=['Tap the menu in this browser and choose Open in browser / Open in Chrome.', 'Open the website in Google Chrome.', 'Tap the Install button again or use Chrome menu ⋮ → Install app.'];
    } else if (state.android) {
      title='Install Vibra on Android';
      intro=intro || 'Chrome has not provided a one-tap installation prompt on this device yet.';
      steps=['Open Vibra directly in Google Chrome.', 'Tap Chrome menu ⋮ at the top-right.', 'Choose Install app or Add to Home screen.','Confirm Install. If only Create shortcut appears, the browser has not approved full PWA installation.'];
    } else {
      intro=intro || 'Your current browser did not provide its native install prompt.';
      steps=['Open Vibra in Chrome or Microsoft Edge.', 'Open the browser menu and select Install app / Install Vibra, if available.'];
    }
    const ol=steps.length?`<ol class="vibra-install-steps">${steps.map(s=>`<li>${s}</li>`).join('')}</ol>`:'';
    root.innerHTML=`<section class="vibra-install-panel" role="dialog" aria-modal="true" aria-labelledby="vibra-pwa-title">
      <button class="vibra-install-close" type="button" data-pwa-close aria-label="Close">×</button>
      <div class="vibra-install-app-row"><img src="${URLS.icon}" alt="Vibra icon" width="64" height="64"><div><strong>Vibra</strong><span>Native Android app (APK)</span></div></div>
      <h2 id="vibra-pwa-title">${title}</h2><p id="vibra-pwa-msg"></p>${ol}
      <div id="vibra-pwa-state" class="vibra-install-check" role="status"></div>
      <div class="vibra-install-actions"><button type="button" class="vibra-install-secondary" data-pwa-copy>Copy website link</button><button type="button" class="vibra-install-primary" data-pwa-retry>Try again</button></div>
      <p style="text-align:center;margin-top:14px;font-size:12px;opacity:.7">The Android version downloads as an APK and needs your confirmation to install.</p>
    </section>`;
    root.querySelector('#vibra-pwa-msg').textContent=intro;
    if (state.ios) root.querySelector('[data-pwa-retry]').hidden=true;
    root.querySelector('#vibra-pwa-state').textContent=state.standalone?'Already installed':state.nativePromptReady?'Native install prompt ready':state.serviceWorkerError?'Service worker error: '+state.serviceWorkerError:'Browser install prompt not ready. Use the instructions above.';
    root.addEventListener('click', e=>{
      if (e.target===root||e.target.closest('[data-pwa-close]')) hide();
      if (e.target.closest('[data-pwa-copy]')) void copyText(URLS.home).then(()=>{e.target.textContent='Link copied';}).catch(()=>{});
      if (e.target.closest('[data-pwa-retry]')) {hide();void startInstall();}
    });
    if(!document.body) return; document.body.append(root);
  }
  function startInstall() {
    // Every website Install App control downloads the actual Android APK, not a PWA.
    // A web page cannot silently install an APK; Android asks the user to approve.
    if (ios()) { guide(); return; }
    if (busy) return;
    busy=true;
    // Navigation is executed synchronously during the user gesture. Do not fetch
    // the GitHub release through CORS or use a window.open blocked by pop-up policies.
    window.location.assign(APK_URL);
    busy=false;
  }
  function updateInstallButtons(){
    const native=Boolean(window.Capacitor?.isNativePlatform?.());
    const done=native || standalone();
    document.body?.classList.toggle('vibra-installed',done);
    document.querySelectorAll('[data-action="install-app"], [data-vibra-install]').forEach(el=>{
      el.hidden=done;
      el.setAttribute('aria-hidden',String(done));
      el.title=done?'Vibra is already installed':ios()?'Add Vibra website to your iPhone':'Download the Vibra Android APK';
    });
  }
  async function setupWorker(){
    if (!secure() || !('serviceWorker' in navigator)) return;
    try {
      swRegistration=await navigator.serviceWorker.register(URLS.worker,{scope:BASE_PATH, updateViaCache:'none'});
      lastSwError='';
      await swRegistration.update().catch(()=>{});
    } catch(e){lastSwError=String(e?.message||e);console.warn('Vibra PWA worker:',e);}
  }
  // Capture as soon as possible, even when app.js or Supabase fails to load.
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;installed=false;try{localStorage.removeItem('vibra-install-confirmed');}catch{}updateInstallButtons();});
  window.addEventListener('appinstalled',()=>{installed=true;installEvent=null;try{localStorage.setItem('vibra-install-confirmed','1');}catch{}hide();updateInstallButtons();});
  document.addEventListener('click',e=>{
    const install=e.target.closest?.('[data-action="install-app"], [data-vibra-install]');
    if(!install) return;
    e.preventDefault();e.stopImmediatePropagation();startInstall();
  },true);
  window.addEventListener('keydown',e=>{if(e.key==='Escape')hide();});
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',()=>{void setupWorker();updateInstallButtons();},{once:true});
  else {void setupWorker();updateInstallButtons();}
  window.VibraInstall={open:startInstall,showGuide:guide,check:status,isStandalone:standalone,refresh:updateInstallButtons};
  const displayQuery=matchMedia('(display-mode: standalone)');
  displayQuery.addEventListener?.('change',updateInstallButtons);
  // Auth renders replace install buttons; refresh visibility when those nodes are inserted.
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>new MutationObserver(changes=>{if(changes.some(change=>change.addedNodes.length))updateInstallButtons();}).observe(document.getElementById('app')||document.body,{childList:true,subtree:true}),{once:true});
  else new MutationObserver(changes=>{if(changes.some(change=>change.addedNodes.length))updateInstallButtons();}).observe(document.getElementById('app')||document.body,{childList:true,subtree:true});
})();
