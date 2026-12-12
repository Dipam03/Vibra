import { Capacitor } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';
import { initNativePush, dispatchTap } from './pushNotifications.js';

if (Capacitor.isNativePlatform()) {
  void initNativePush().catch(error=>console.warn('Android notifications unavailable:',error));
  // Keep OAuth callbacks if Android opens a new Activity while the React
  // feature controller is still importing.
  const deliver = (url) => {
    if(typeof url!=='string')return;
    const dm=url.match(/^vibra:\/\/notification\/([0-9a-f-]{36})$/i);
    if(dm){dispatchTap({notification_id:dm[1]});return;}
    if(!url.startsWith('vibra://auth'))return;
    const handler = window.__VIBRA_HANDLE_NATIVE_AUTH__;
    if (typeof handler === 'function') {
      void Promise.resolve(handler(url)).catch(error=>{
        console.error('Vibra authentication callback failed:', error?.message || error);
      });
    } else {
      window.__VIBRA_PENDING_AUTH_URL__ = url;
    }
  };

  void NativeApp.addListener('appUrlOpen',({url})=>deliver(url));
  void NativeApp.getLaunchUrl().then(result=>deliver(result?.url)).catch(()=>{});

  // Native Android hardware Back: close modal > Home from other tab >
  // scroll Home to top > leave the app. Never silently exit mid-video.
  void NativeApp.addListener('backButton',()=>{
    const overlay=document.querySelector(
      '.modal-backdrop, .story-backdrop, .dialog-backdrop, #modal-root .modal, #modal-root .story-viewer'
    );
    if (overlay) {
      const close=document.querySelector('[data-action="close-modal"], [data-action="close-story"]');
      if (close) { close.click(); return; }
    }
    const clearSelection=document.querySelector('[data-action="dm-clear-selection"]');
    if(clearSelection){clearSelection.click();return;}
    const backChat=document.querySelector('.view-messages [data-action="close-chat"]');
    if(backChat){backChat.click();return;}
    const shell=document.querySelector('.app-shell');
    if (!shell) { void NativeApp.exitApp(); return; }
    if (!shell.classList.contains('view-home')) {
      const home=document.querySelector('.mobile-bottom [data-view="home"]')
        ||document.querySelector('.sidebar [data-view="home"]')
        ||document.querySelector('[data-action="nav"][data-view="home"]');
      if(home){home.click();return;}
    }
    if (window.scrollY>72) {
      window.scrollTo({top:0,left:0,behavior:'instant'});
      return;
    }
    void NativeApp.exitApp();
  });
}
