// Vibra Android v4.4: Android-only FCM registration and notification tap routing.
// Never transmit device tokens to a third-party service: Supabase RLS owns them.
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { createPushPermissionFlow } from './pushPermission.js';

export const isAndroidApp=Capacitor.getPlatform()==='android';
export const firebaseAvailable=typeof __VIBRA_FCM_CONFIGURED__!=='undefined' && __VIBRA_FCM_CONFIGURED__===true;

let listenersPromise=null;
let registrationTask=null;
const getPermission=createPushPermissionFlow({check:()=>PushNotifications.checkPermissions(),request:()=>PushNotifications.requestPermissions(),storage:(()=>{try{return window.localStorage;}catch{return null;}})()});
let token='';
const taps=new Set();

function alertApp(message){
  window.dispatchEvent(new CustomEvent('vibra:push-status',{detail:{message}}));
}
export function dispatchTap(data){
  if(!data || typeof data!=='object')return;
  const id=String(data.notification_id||'');
  if(!/^[0-9a-f-]{36}$/i.test(id))return;
  if(taps.has(id))return;
  taps.add(id);
  setTimeout(()=>taps.delete(id),2500);
  if(typeof window.__VIBRA_PUSH_OPEN__==='function'){
    void Promise.resolve(window.__VIBRA_PUSH_OPEN__(data))
      .catch(error=>console.warn('Could not open Vibra notification:',error));
  }else window.__VIBRA_PUSH_PENDING__=data;
}

export async function initNativePush(){
  if(!isAndroidApp||!firebaseAvailable)return false;
  if(listenersPromise)return listenersPromise;
  listenersPromise=(async()=>{
  const handles=[];
  try {
    handles.push(await PushNotifications.addListener('registration',result=>{
      token=String(result.value||'');
      if(token)window.dispatchEvent(new CustomEvent('vibra:fcm-token',{detail:{token}}));
    }));
    handles.push(await PushNotifications.addListener('registrationError',error=>{
      console.warn('Vibra FCM registration error:',error?.error||'unknown');
      alertApp('Could not connect push notifications. Try again later.');
    }));
    handles.push(await PushNotifications.addListener('pushNotificationReceived',notification=>{
      if(notification?.data?.notification_id)
        window.dispatchEvent(new CustomEvent('vibra:push-received',{detail:notification.data}));
    }));
    handles.push(await PushNotifications.addListener('pushNotificationActionPerformed',action=>dispatchTap(action?.notification?.data)));
    await PushNotifications.createChannel({id:'vibra_messages',name:'Vibra messages',description:'Direct messages and chat requests',importance:4,visibility:0,vibration:true,sound:'default'});
    await PushNotifications.createChannel({
      id:'vibra_activity',
      name:'Vibra Activity',
      description:'Messages, comments, likes, and follows',
      importance:4, visibility:1,
      vibration:true,
      sound:'default'
    });
    return true;
  } catch(error){
    await Promise.allSettled(handles.map(handle=>handle.remove()));
    listenersPromise=null;
    console.warn('Vibra native push listeners unavailable:',error);
    return false;
  }
  })();
  return listenersPromise;
}

export async function requestInitialPushPermission(){
  if(!isAndroidApp||!firebaseAvailable)return {receive:'denied'};
  return getPermission({autoPrompt:true});
}

export async function registerNativePush(){
  if(!isAndroidApp)return {enabled:false,reason:'Android installation required'};
  if(!firebaseAvailable)return {enabled:false,reason:'Firebase FCM is not configured for this APK'};
  if(registrationTask)return registrationTask;
  registrationTask=(async()=>{
    if(!await initNativePush())return {enabled:false,reason:'Could not initialize notifications'};
    const permission=await getPermission();
    if(permission.receive!=='granted')return {enabled:false,reason:'Notifications are off. You can allow them in Android Settings.'};
    await PushNotifications.register();
    return {enabled:true,token};
  })().finally(()=>{registrationTask=null;});
  return registrationTask;
}
export function getCurrentPushToken(){return token;}
