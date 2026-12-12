import React from 'react';
import { Icon } from './Icons.jsx';
import { Capacitor } from '@capacitor/core';

// Android app is an installed native container. Never offer the website install flow.
const nativeAndroidApp = Capacitor.isNativePlatform() || __VIBRA_ANDROID_BUILD__ === true;

// These controls are true React components. data-action keeps compatibility with
// Vibra's existing, battle-tested social action dispatcher during migration.
const tabs=[
  ['home','home','Home'],['explore','explore','Explore'],['create','create','Create'],
  ['reels','reels','Reels'],['profile','user','Profile']
];
export function TopHeader({view,unread,chatUnread=0}) {
  return <header className="mobile-header" aria-label="Vibra navigation">
    <button type="button" className="brand" data-action="nav" data-view="home" aria-label="Vibra Home">
      <span className="brand-emblem">v.</span>vibra<span className="brand-dot">.</span>
    </button>
    {view==='home' && <div className="mobile-head-actions">
      {!nativeAndroidApp && <button type="button" className="icon-btn mobile-install-btn" data-action="install-app" title="Download Vibra Android" aria-label="Download Vibra Android"><Icon name="download" size={17}/><span>Install</span></button>}
      <button type="button" className="icon-btn" data-action="nav" data-view="notifications" aria-label={`Activity${unread?` (${unread} unread)`: ""}`}><Icon name="heart"/>{unread>0 && <span className="vibra-unread-badge">{unread>99?"99+":unread}</span>}</button>
      <button type="button" className="icon-btn" data-action="nav" data-view="messages" aria-label={`Messages${chatUnread?` (${chatUnread} unread)`: ""}`}><Icon name="send" size={22}/>{chatUnread>0 && <span className="vibra-unread-badge">{chatUnread>99?"99+":chatUnread}</span>}</button>
    </div>}
  </header>;
}
export function BottomNav({view,avatarHtml=''}) {
  return <nav className="mobile-bottom" aria-label="Primary navigation">
    {tabs.map(([name,ic,label])=><button type="button" key={name} className={view===name?'active':''} data-action={name==='create'?'open-create':'nav'} data-view={name} aria-label={label} title={label} aria-current={view===name?'page':undefined}>
      {name==='profile'? <span className="react-avatar-slot" dangerouslySetInnerHTML={{__html:avatarHtml}}/>:<Icon name={ic} size={24}/>}
    </button>)}
  </nav>;
}

export function LegacySidebar({html}) { return <div className="react-layout-slot" dangerouslySetInnerHTML={{__html:html}}/>; }
export function LegacyRightRail({html}) { return <div className="react-layout-slot" dangerouslySetInnerHTML={{__html:html}}/>; }
