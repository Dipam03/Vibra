// Vibra Android v4.4: Android-only FCM registration and notification tap routing.
// Never transmit device tokens to a third-party service: Supabase RLS owns them.
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';

export const isAndroidApp=Capacitor.getPlatform()==='android';
export const firebaseAvailable=typeof __VIBRA_FCM_CONFIGURED__!=='undefined' && __VIBRA_FCM_CONFIGURED__===true;

let listenersReady=false;
let token='';
const taps=new Set();

function alertApp(message){
  window.dispatchEvent(new CustomEvent('vibra:push-status',{detail:{message}}));
}
function dispatchTap(data){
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
  if(!isAndroidApp||!firebaseAvailable||listenersReady)return;
  listenersReady=true;
  try {
    await PushNotifications.addListener('registration',result=>{
      token=String(result.value||'');
      if(token)window.dispatchEvent(new CustomEvent('vibra:fcm-token',{detail:{token}}));
    });
    await PushNotifications.addListener('registrationError',error=>{
      console.warn('Vibra FCM registration error:',error?.error||'unknown');
      alertApp('Could not connect push notifications. Try again later.');
    });
    await PushNotifications.addListener('pushNotificationReceived',notification=>{
      if(notification?.data?.notification_id)
        window.dispatchEvent(new CustomEvent('vibra:push-received',{detail:notification.data}));
    });
    await PushNotifications.addListener('pushNotificationActionPerformed',action=>dispatchTap(action?.notification?.data));
    await PushNotifications.createChannel({id:'vibra_messages',name:'Vibra messages',description:'Direct messages and chat requests',importance:4,visibility:0,vibration:true,sound:'default'});
    await PushNotifications.createChannel({
      id:'vibra_activity',
      name:'Vibra Activity',
      description:'Messages, comments, likes, and follows',
      importance:4, visibility:1,
      vibration:true,
      sound:'default'
    });
  } catch(error){
    listenersReady=false;
    console.warn('Vibra native push listeners unavailable:',error);
  }
}

export async function registerNativePush({askPermission=false}={}){
  if(!isAndroidApp)return {enabled:false,reason:'Android installation required'};
  if(!firebaseAvailable)return {enabled:false,reason:'Firebase FCM is not configured for this APK'};
  await initNativePush();
  let permission=await PushNotifications.checkPermissions();
  if(permission.receive!=='granted' && askPermission){
    permission=await PushNotifications.requestPermissions();
  }
  if(permission.receive!=='granted')
    return {enabled:false,reason:'Notifications permission not granted'};
  await PushNotifications.register();
  return {enabled:true,token};
}
export function getCurrentPushToken(){return token;}
