import React, {useEffect, useState} from 'react';
import SupabaseConnectivityNotice from './components/SupabaseConnectivityNotice.jsx';
import './supabase-connectivity.css';
import {flushSync} from 'react-dom';
import {TopHeader,BottomNav,LegacySidebar,LegacyRightRail} from './components/ReactChrome.jsx';
import {Screen} from './components/Screens.jsx';
import { requestInitialPushPermission } from './native/pushNotifications.js';

const initial={kind:'loading'};

function LoadingScreen(){
  return <main className="loading-screen"><div className="logo-mark">v.</div><p>Loading Vibra React…</p></main>;
}
function SocialApp({model}) {
  return <div className={`app-shell view-${model.view}`}>
    <LegacySidebar html={model.sidebar}/>
    <div className="center-panel">
      <TopHeader view={model.view} unread={model.unread} chatUnread={model.chatUnread}/>
      <Screen view={model.view} html={model.screen}/>
    </div>
    <LegacyRightRail html={model.rightRail}/>
    <BottomNav view={model.view} avatarHtml={model.meAvatar}/>
    <div id="modal-root" dangerouslySetInnerHTML={{__html:model.modal||''}}/>
  </div>;
}

/**
 * Feature-preserving React migration.
 * The React root controls the shell, route components and app rendering.
 * The original controller continues Supabase queries, click commands, Reels
 * playback, story/media hydration and modal actions until they are ported.
 */
export default function App(){
  const [model,setModel]=useState(initial);
  useEffect(()=>{
    let mounted=true;
    // Start the Android system prompt on first app launch, even on the login screen.
    // Do not register or associate an FCM token until an account is authenticated.
    void requestInitialPushPermission().catch(error=>console.warn('Notification permission check unavailable',error));
    window.__VIBRA_REACT_RENDER__=(snapshot)=>{
      if(!mounted)return;
      // The legacy dispatcher hydrates images, installs observers and focuses
      // fields immediately after a render. Commit synchronously before those.
      flushSync(()=>setModel(snapshot));
    };
    // Dynamic import ensures React's bridge exists before the old engine boots.
    import('./legacy/social-engine.js').catch(error=>{
      console.error('Vibra feature engine could not start',error);
      if(mounted)setModel({kind:'error',message:error?.message||'Could not start the application'});
    });
    return ()=>{mounted=false;delete window.__VIBRA_REACT_RENDER__;};
  },[]);
  return <div id="app">
    <SupabaseConnectivityNotice />
    {model.kind==='loading' && <LoadingScreen/>}
    {model.kind==='error' && <main className="loading-screen"><div className="logo-mark">v.</div><h2>Something went wrong</h2><p>{model.message}</p><button className="primary-btn" onClick={()=>window.location.reload()}>Reload</button></main>}
    {model.kind==='html' && <div className="react-html-page" dangerouslySetInnerHTML={{__html:model.html}}/>}
    {model.kind==='app' && <SocialApp model={model}/>}
  </div>;
}
