import {getReelSheetRect} from '../lib/reel-sheet-layout.js';
import './moderation.css';
/* Vibra original feature engine, retained during Vite/React migration.
   Existing Supabase social actions and RLS-integrated workflows remain intact.
   UI frame is now rendered by React rather than replacing #app.innerHTML.
*/
import { createClient } from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';
import { isAndroidApp, firebaseAvailable, registerNativePush, getCurrentPushToken } from '../native/pushNotifications.js';
import {authRedirectUrl,CANONICAL_WEB_URL,normalizePublicConfig,profileUsernameCandidates,friendlyAuthError} from '../lib/auth-utils.js';
import {makeSnapshot,readSnapshot,writeSnapshot,cacheKey,clearSnapshots} from '../lib/session-cache.js';
const savedPublicConfig=(()=>{try{return JSON.parse(localStorage.getItem('vibra-public-supabase')||'null');}catch{return null;}})();
const config = normalizePublicConfig(window.VIBRA_CONFIG) || normalizePublicConfig(savedPublicConfig) || {};
const ready = !!normalizePublicConfig(config);
const AUTH_REDIRECT=authRedirectUrl(location.origin);
const IS_NATIVE_ANDROID=Capacitor.isNativePlatform() || __VIBRA_ANDROID_BUILD__ === true;
const NATIVE_OAUTH_REDIRECT='vibra://auth';
// Email confirmations, password-reset emails, and OAuth callbacks always return
// to the one stable production origin, regardless of preview/GitHub Pages host.
// This exact URL must also be allowed by Supabase Auth -> URL Configuration.
// Supabase's default Site URL (localhost:3000) cannot be fixed in browser code.
const EMAIL_CONFIRM_REDIRECT=CANONICAL_WEB_URL;

const sdkLoadError = null;
const db = ready ? createClient(config.supabaseUrl, config.supabasePublishableKey, {
  auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: !IS_NATIVE_ANDROID, flowType:IS_NATIVE_ANDROID?'pkce':'implicit' }
}) : null;
const app = document.getElementById('app');
const S = {
  user: null, me: null, reachAdmin:false, adminAccounts:[], adminQuery:'', reachRecorded:new Set(), bootError:null, authBusy:false, authMode:'login', view: 'home', viewUser: null, feedMode: 'all', profileTab: 'posts',
  feed: [], explore: [], reels: [], stories: [], suggestions: [], following: new Map(),
  people: new Map(), posts: new Map(), saved: new Set(), notifications: [], blocked: new Set(),
  conversations: [], activeChat: null, selectedMessage:null, messages: [], searchResults: [], searchPosts: [],
  searchText: '', modal: null, previewFiles: [], uploadType: 'post', busy: false,
  light: (()=>{try{return localStorage.getItem('vibra-theme')==='light';}catch{return false;}})(),
  signed: new Map(), profileFresh:new Map(), viewFresh:new Map(), reelCacheKey:'', cachedFeed:false, feedToken: 0, screenToken: 0, channel: null, chatChannel: null,
  storyPointer: 0, storyItems: [], storyStats: new Map(), storyInsightsOpen:false,
  postObserver:null, postSeen:new Set(), installPrompt:null, installed: window.matchMedia?.('(display-mode: standalone)').matches||false,
  inboxTab:'chats', reelObserver: null, reelPausedByUser:new Set(), preview: false, shareSearchResults:[], lastShareId:null, chatSummaries:new Map(),
  reelActiveId:null, reelStartId:null, reelTag:'', reelOffset:0, reelHasMore:true, reelLoadingMore:false,
  reelProgress:new Map(), reelInterests:{}, reelUpdatedAt:0, reelTracking:new Set(), reelPersistTimer:0, reelLastLocalSave:0,
  homeScrollY:0, reelRestoreFromServer:false, reelViewTotals:new Map(), reelViewRecorded:new Set(), feedPending:false, feedError:null,
  pushPreferences:{enabled:true,messages:true,likes:true,comments:true,follows:true,mentions:true,stories:true,suggestions:true}, pushRegistered:false, activityUnread:0, chatUnread:0
};
const cacheScope=(()=>{try{return new URL(config.supabaseUrl).hostname;}catch{return 'default';}})();
function restoreFastCache(owner){
 if(!IS_NATIVE_ANDROID)return false;
 try{
  const x=readSnapshot(localStorage,cacheKey(cacheScope,owner),owner);if(!x)return false;
  S.me=x.profile;S.people.set(owner,x.profile);
  x.people.forEach(p=>S.people.set(p.id,p));x.posts.forEach(p=>S.posts.set(p.id,p));
  S.feed=x.posts;S.cachedFeed=x.posts.length>0;return true;
 }catch{return false;}
}
function saveFastCache(){
 const owner=uid();if(!IS_NATIVE_ANDROID||!owner||!S.me||S.cachedFeed)return;
 try{const clean=S.feed.filter(p=>!pendingPost(p.id)&&!p.reach_priority&&!S.blocked.has(p.user_id)&&S.profileFresh.has(p.user_id));
 writeSnapshot(localStorage,cacheKey(cacheScope,owner),makeSnapshot({owner,profile:S.me,posts:clean,people:S.people}));}catch{}
}
function resetFastCache({disk=false}={}){
 resetMediaCache();S.profileFresh.clear();S.viewFresh.clear();S.reelCacheKey='';S.cachedFeed=false;
 if(disk)try{clearSnapshots(localStorage);}catch{}
}
function invalidateDiscovery(){S.viewFresh.clear();S.cachedFeed=false;try{clearSnapshots(localStorage);}catch{}}

const ICON_PATHS = {
  'target':'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  'history':'<path d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m4-1v5l3 2"/>',
  'megaphone':'<path d="m3 9 13-5v16L3 15zM7 16l2 5h3l-2-5M19 9l2-1m-2 8 2 1"/>',
  'refresh-cw':'<path d="M20 11a8 8 0 0 0-13.5-5.8L3 9m0-5v5h5m-4 4a8 8 0 0 0 13.5 5.8L21 15m0 5v-5h-5"/>',
  'flag':'<path d="M4 22V3m0 1c5-4 10 4 16 0v12c-6 4-11-4-16 0"/>',
  'house':'<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22v-8h6v8"/>',
  'search':'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>',
  'compass':'<circle cx="12" cy="12" r="10"/><path d="m16.2 7.8-2.7 5.7-5.7 2.7 2.7-5.7z"/>',
  'clapperboard':'<path d="M4 11h16v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M4 11 2.3 6.1a2 2 0 0 1 1.3-2.6L17.5.2a2 2 0 0 1 2.4 1.4l1.5 5L4 11Z"/><path d="m6.7 3.4 4.5 6M13.4 1.7l4.5 6"/>',
  'send':'<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  'heart':'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',
  'square-plus':'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 8v8m-4-4h8"/>',
  'circle-user-round':'<circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3"/><path d="M5.5 19c1.2-4.4 11.8-4.4 13 0"/>',
  'settings':'<path d="M12 2.5 14 4l2.5-.4 1.5 2.2-.5 2.4L20 10v4l-2.5 1.8.5 2.4-1.5 2.2L14 20l-2 1.5L10 20l-2.5.4L6 18.2l.5-2.4L4 14v-4l2.5-1.8L6 5.8l1.5-2.2L10 4Z"/><circle cx="12" cy="12" r="3"/>',
  'plus':'<path d="M12 5v14M5 12h14"/>',
  'message-circle':'<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5A8.5 8.5 0 1 1 21 11.5Z"/>',
  'bookmark':'<path d="M5 4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v18l-7-5-7 5z"/>',
  'badge-check':'<path d="m12 2 2.3 1.5 2.7-.1 1.2 2.5 2.3 1.4-.3 2.7L22 12l-1.8 2 .3 2.7-2.3 1.4-1.2 2.5-2.7-.1L12 22l-2.3-1.5-2.7.1-1.2-2.5-2.3-1.4.3-2.7L2 12l1.8-2-.3-2.7 2.3-1.4L7 3.4l2.7.1Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  'ellipsis':'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  'sliders-horizontal':'<path d="M4 7h9m4 0h3M4 17h3m4 0h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  'check-check':'<path d="m18 6-7 7-3-3m14 0-10 10-4-4M2 12l4 4"/>',
  'check-circle':'<circle cx="12" cy="12" r="10"/><path d="m8 12 3 3 5-6"/>',
  'circle-alert':'<circle cx="12" cy="12" r="10"/><path d="M12 8v4m0 4h.01"/>',
  'arrow-right':'<path d="M5 12h14m-6-6 6 6-6 6"/>',
  'arrow-left':'<path d="M19 12H5m6-6-6 6 6 6"/>',
  'chevron-right':'<path d="m9 18 6-6-6-6"/>',
  'chevron-left':'<path d="m15 18-6-6 6-6"/>',
  'camera':'<path d="M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="4"/>',
  'grid-3x3':'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18m6-18v18M3 9h18M3 15h18"/>',
  'sparkles':'<path d="m12 3 1.8 6.2L20 11l-6.2 1.8L12 19l-1.8-6.2L4 11l6.2-1.8Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8ZM5 2l.6 1.4L7 4l-1.4.6L5 6l-.6-1.4L3 4l1.4-.6Z"/>',
  'images':'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/><circle cx="13" cy="13" r="1"/><path d="m8 19 4-4 3 3 2-2 4 3"/>',
  'image-plus':'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 9h6m-3-3v6m-9 6 5-5 4 4 3-3 6 6"/>',
  'image-off':'<path d="M4 4 20 20M9 3h10a2 2 0 0 1 2 2v11M3 9V5a2 2 0 0 1 2-2h.5M3 14v5a2 2 0 0 0 2 2h14M3 18l5-5 3 3m4-2 2-2"/>',
  'info':'<circle cx="12" cy="12" r="10"/><path d="M12 11v5m0-8h.01"/>',
  'key-round':'<circle cx="8" cy="15" r="5"/><path d="m11.5 11.5 7.5-7.5 3 3-2 2m-2 0 2 2"/>',
  'link':'<path d="M10 13a5 5 0 0 0 7 .5l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.5l-3 3a5 5 0 0 0 7 7l2-2"/>',
  'lock':'<rect x="4" y="10" width="16" height="12" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/>',
  'lock-keyhole':'<rect x="4" y="10" width="16" height="12" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15" r="1"/><path d="M12 16v2"/>',
  'log-out':'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  'map-pin':'<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  'messages-square':'<rect x="3" y="3" width="15" height="14" rx="2"/><path d="M8 17v4l5-4m4-9h3a2 2 0 0 1 2 2v10h-6"/>',
  'pencil':'<path d="m15 5 4 4M3 21l5-.8L21 7a2.8 2.8 0 0 0-4-4L4 16Z"/>',
  'search-check':'<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16.2 16.2 5 5m-14-11 2 2 4-4"/>',
  'settings-2':'<path d="M4 7h16m-16 10h16"/>',
  'shield-ban':'<path d="M12 22c6-3 8-8 8-14l-8-5-8 5c0 6 2 11 8 14Z"/><path d="m6 6 12 12"/>',
  'shield-check':'<path d="M12 22c6-3 8-8 8-14l-8-5-8 5c0 6 2 11 8 14Z"/><path d="m8 12 3 3 5-5"/>',
  'square-pen':'<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M16 5l3 3M10 14l9-9a2.1 2.1 0 0 1 3 3l-9 9-4 1Z"/>',
  'sun-moon':'<circle cx="9" cy="9" r="4"/><path d="M9 1v2m0 12v2M1 9h2m12 0h2m-3.8-6.2 1.4-1.4M4.8 13.2l-1.4 1.4M20 14a7 7 0 1 1-8 8 7 7 0 0 0 8-8Z"/>',
  'trash-2':'<path d="M3 6h18m-2 0-1 15H6L5 6m3 0V3h8v3M10 10v7m4-7v7"/>',
  'user-round-pen':'<circle cx="10" cy="8" r="4"/><path d="M3 21v-3a7 7 0 0 1 11-5.8m2 3.8 4-4 2 2-4 4-3 1Z"/>',
  'user-plus':'<circle cx="9" cy="8" r="4"/><path d="M2 21v-2a7 7 0 0 1 13-4m4-7v8m-4-4h8"/>',
  'user-check':'<circle cx="9" cy="8" r="4"/><path d="M2 21v-2a7 7 0 0 1 13-4m2-3 2 2 4-4"/>',
  'user-x':'<circle cx="9" cy="8" r="4"/><path d="M2 21v-2a7 7 0 0 1 13-4m3-5 5 5m0-5-5 5"/>',
  'clock':'<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  'x':'<path d="M18 6 6 18M6 6l12 12"/>',
  'play':'<path d="M8 5v14l11-7Z"/>',
  'pause':'<path d="M8 5v14M16 5v14"/>',
  'download':'<path d="M12 3v13m-5-5 5 5 5-5M4 19h16"/>',
  'eye':'<path d="M2 12s3.7-7 10-7 10 7 10 7-3.7 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  'users':'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 3.1a4 4 0 0 1 0 7.8M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>',
  'inbox':'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 13h5l2 3h4l2-3h5"/>'
};
const I = (icon, size=22, cls='') => `<svg class="lucide ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[icon]||ICON_PATHS.sparkles}</svg>`;
const h = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const a = h;
const uid = () => S.user?.id;

// Reel playback + hashtag preferences belong to the signed-in account, not a global browser state.
// Supabase sync keeps the most recent reel/time available across devices; the local cache also
// works offline. No other users can read another account's watch state (see migration RLS).
const REEL_PAGE_SIZE=22;
const reelTagList = caption => [...new Set([...String(caption||'').matchAll(/#([\p{L}\p{N}_]{2,40})/gu)].map(m=>m[1].toLowerCase()))].slice(0,12);
const normalizedReelTag = tag => String(tag||'').replace(/^#/,'').toLowerCase().match(/^[\p{L}\p{N}_]{2,40}$/u)?.[0]||'';
function reelStorageKey() { return `vibra-reel-state-v3.7:${uid()||'guest'}`; }
function readReelState() {
  S.reelActiveId=null;S.reelStartId=null;S.reelTag='';S.reelProgress=new Map();S.reelInterests={};S.reelUpdatedAt=0;
  try {
    const old=JSON.parse(localStorage.getItem(reelStorageKey())||'{}');
    if(old.id && /^[\da-f-]{36}$/i.test(old.id))S.reelActiveId=old.id;
    S.reelProgress=new Map(Object.entries(old.progress||{}).filter(([id,t])=>/^[\da-f-]{36}$/i.test(id)&&Number.isFinite(t)&&t>=0).slice(-60));
    S.reelInterests=Object.fromEntries(Object.entries(old.tags||{}).filter(([tag,n])=>normalizedReelTag(tag)&&Number.isFinite(n)&&n>0).slice(0,60));
    S.reelUpdatedAt=Number(old.updatedAt)||0;
  }catch(e){console.warn('Watch history unavailable',e);}
}
function storeReelState({remote=false}={}) {
  if(!uid())return;
  S.reelUpdatedAt=Date.now();
  try {localStorage.setItem(reelStorageKey(),JSON.stringify({id:S.reelActiveId,progress:Object.fromEntries([...S.reelProgress].slice(-60)),tags:S.reelInterests,updatedAt:S.reelUpdatedAt}));}
  catch(e){console.warn('Could not save reel position locally',e);}
  if(remote && !S.reelPersistTimer){
    S.reelPersistTimer=setTimeout(()=>{S.reelPersistTimer=0;void syncReelState();},6500);
  }
}
async function loadRemoteReelState() {
  if(!db||!uid())return;
  const id=uid();
  const {data,error}=await db.from('reel_watch_state').select('reel_id,position_seconds,hashtag_preferences,updated_at').eq('user_id',id).maybeSingle();
  if(error){console.warn('Reel syncing unavailable (run v3.7 SQL for cross-device resume):',error.message);return;}
  if(!data || id!==uid() || Date.parse(data.updated_at)<=S.reelUpdatedAt)return;
  if(data.reel_id){S.reelActiveId=data.reel_id;S.reelProgress.set(data.reel_id,Math.max(0,Number(data.position_seconds)||0));}
  S.reelInterests=data.hashtag_preferences&&typeof data.hashtag_preferences==='object'?data.hashtag_preferences:{};
  S.reelUpdatedAt=Date.parse(data.updated_at)||0;
  S.reelRestoreFromServer=true;
  try{localStorage.setItem(reelStorageKey(),JSON.stringify({id:S.reelActiveId,progress:Object.fromEntries(S.reelProgress),tags:S.reelInterests,updatedAt:S.reelUpdatedAt}));}catch{}
}
async function syncReelState(){
  if(!db||!uid()||!S.reelActiveId)return;
  const id=uid();
  const payload={user_id:id,reel_id:S.reelActiveId,position_seconds:Math.max(0,Number(S.reelProgress.get(S.reelActiveId)||0)),hashtag_preferences:S.reelInterests,updated_at:new Date(S.reelUpdatedAt||Date.now()).toISOString()};
  const {error}=await db.from('reel_watch_state').upsert(payload,{onConflict:'user_id'});
  if(error)console.warn('Could not sync reel watch state:',error.message);
}
function captureReelPlayback({persist=false}={}) {
  const cards=[...document.querySelectorAll('.app-shell.view-reels .reel-item')];
  if(!cards.length)return;
  const center=innerHeight*.5;
  const card=cards.reduce((best,el)=>Math.abs(el.getBoundingClientRect().top+el.offsetHeight*.5-center)<Math.abs(best.getBoundingClientRect().top+best.offsetHeight*.5-center)?el:best,cards[0]);
  const id=card?.dataset.reelId;
  if(!id)return;
  S.reelActiveId=id;
  const video=card.querySelector('video.reel-vid');
  if(video && Number.isFinite(video.currentTime) && video.currentTime>0)S.reelProgress.set(id,video.currentTime);
  if(persist)storeReelState({remote:true});
}
function reelInterest(tag,bonus=1){
  const key=normalizedReelTag(tag);if(!key)return;
  S.reelInterests[key]=Math.min(100,Number(S.reelInterests[key]||0)+bonus);
  // Keep a bounded preference profile, not an unlimited activity log.
  S.reelInterests=Object.fromEntries(Object.entries(S.reelInterests).sort((a,b)=>b[1]-a[1]).slice(0,40));
  storeReelState({remote:true});
}
function learnFromReel(id,bonus=1){
  const post=S.posts.get(id);if(!post)return;
  reelTagList(post.caption).forEach(tag=>{S.reelInterests[tag]=Math.min(100,Number(S.reelInterests[tag]||0)+bonus);});
  S.reelInterests=Object.fromEntries(Object.entries(S.reelInterests).sort((a,b)=>b[1]-a[1]).slice(0,40));
  storeReelState({remote:true});
}
function reelRelevance(post,anchor){
  const tags=reelTagList(post.caption),refTags=new Set(reelTagList(anchor?.caption));
  const similar=tags.filter(tag=>refTags.has(tag)).length;
  const interest=tags.reduce((sum,tag)=>sum+Math.min(8,Math.sqrt(Number(S.reelInterests[tag]||0))*2),0);
  const following=S.following.get(post.user_id)==='accepted'?5:0;
  const sameCreator=anchor&&post.user_id===anchor.user_id?2:0;
  const likes=post.liked?2:0, saved=S.saved.has(post.id)?3:0;
  const ageDays=Math.max(0,(Date.now()-new Date(post.created_at).getTime())/86400000);
  return similar*7+interest+following+sameCreator+likes+saved+2/(1+ageDays/7)+Math.min(5,Math.log1p(post.likeCount||0))+Math.min(4,Math.log1p(post.commentCount||0));
}
function orderRecommendedReels(posts,anchorId){
  const anchor=posts.find(p=>p.id===anchorId)||S.posts.get(anchorId);
  const distinct=[...new Map(posts.filter(p=>p?.is_reel).map(p=>[p.id,p])).values()];
  const organic=distinct.filter(p=>!p.reach_priority).sort((a,b)=>reelRelevance(b,anchor)-reelRelevance(a,anchor)||new Date(b.created_at)-new Date(a.created_at));
  const extras=distinct.filter(p=>p.reach_priority);const ordered=[...organic];extras.forEach((p,i)=>ordered.splice(Math.min(ordered.length,3+i*6),0,p));
  if(anchor&&ordered.some(p=>p.id===anchor.id))return [ordered.find(p=>p.id===anchor.id),...ordered.filter(p=>p.id!==anchor.id)];
  return ordered;
}
function currentReelTags(){
  const tags=[...Object.entries(S.reelInterests).sort((a,b)=>b[1]-a[1]).map(([tag])=>tag)];
  for(const p of S.reels)for(const tag of reelTagList(p.caption))if(!tags.includes(tag))tags.push(tag);
  return tags.slice(0,4);
}
function restoreReelViewport(){
  if(S.view!=='reels'||S.loading)return;
  const scroll=document.querySelector('.reel-scroll'),id=S.reelStartId||S.reelActiveId;
  if(!scroll)return;
  const cards=[...scroll.querySelectorAll('.reel-item')];
  const index=Math.max(0,cards.findIndex(el=>el.dataset.reelId===id));
  // Scroll inside the fullscreen snap container; never scroll the whole page here.
  scroll.scrollTop=index*scroll.clientHeight;
  S.reelActiveId=cards[index]?.dataset.reelId||null;
  S.reelStartId=null;
  if(scroll.dataset.vibraScrollBound)return;scroll.dataset.vibraScrollBound='1';
  scroll.addEventListener('scroll',()=>{
    if(S.view!=='reels')return;
    if(scroll._reelScrollDebounce)clearTimeout(scroll._reelScrollDebounce);
    scroll._reelScrollDebounce=setTimeout(()=>{
      captureReelPlayback({persist:true});
      const current=Math.round(scroll.scrollTop/Math.max(1,scroll.clientHeight));
      if(current>=scroll.querySelectorAll('.reel-item').length-5)void loadMoreReels();
    },135);
  },{passive:true});
}
async function openReelFromPost(id){
  const post=S.posts.get(id);
  if(!post?.is_reel)throw Error('This item is not a reel');
  S.reelTag=''; S.reelStartId=id;
  await loadScreen('reels');
}
async function showReelsForHashtag(tag){
  const clean=normalizedReelTag(tag);
  if(tag && !clean)return;
  captureReelPlayback({persist:true});
  S.reelTag=clean;S.reelStartId=null;
  // Hashtag views start at the first matching Reel, rather than an unrelated resume item.
  S.reelActiveId=null;
  await loadScreen('reels');
}

const niceTime = d => { const t = new Date(d); const n = Math.max(0,(Date.now()-t.getTime())/1000); return n<60?'now':n<3600?`${Math.floor(n/60)}m`:n<86400?`${Math.floor(n/3600)}h`:n<604800?`${Math.floor(n/86400)}d`:t.toLocaleDateString(undefined,{month:'short',day:'numeric'}); };
const num = n => n>=1e6?(n/1e6).toFixed(1)+'m':n>=1e3?(n/1e3).toFixed(1)+'k':String(n||0);
// Reel views are UNIQUE signed-in viewers who actually played a Reel for at least 2 seconds.
// The total is maintained by a database trigger; viewers cannot edit totals themselves.
const reelViews = id => Math.max(0,Number(S.reelViewTotals.get(id)||0));
const reelViewMarkup = (id,klass='') => `<span class="reel-view-counter ${klass}" title="Unique accounts that watched this reel">${I('play',15)}<span class="reel-view-value" data-view-count-id="${a(id)}">${num(reelViews(id))}</span><span class="reel-views-word">views</span></span>`;
function updateReelViewCount(id,count){
  const value=Math.max(0,Number(count)||0);
  S.reelViewTotals.set(id,value);
  document.querySelectorAll('[data-view-count-id]').forEach(el=>{
    if(el.dataset.viewCountId===id)el.textContent=num(value);
  });
}
async function loadReelViewCounts(ids){
  if(!db||!uid())return;
  const reels=[...new Set(ids.filter(Boolean))];
  if(!reels.length)return;
  const {data,error}=await db.from('reel_view_totals').select('reel_id,views').in('reel_id',reels);
  if(error){console.warn('Reel views unavailable: deploy v3.8 SQL:',error.message);return;}
  const found=new Map((data||[]).map(row=>[row.reel_id,row.views]));
  for(const id of reels)updateReelViewCount(id,found.get(id)||0);
}
async function recordReelView(id){
  const viewer=uid(),post=S.posts.get(id);
  if(!document.hidden)void recordReachImpression(id);
  if(!db||!viewer||!post?.is_reel||post.user_id===viewer||S.reelViewRecorded.has(id))return;
  S.reelViewRecorded.add(id);
  try{
    // Conflicting (reel,viewer) means this account has already been counted.
    const {error}=await db.from('reel_video_views').upsert({reel_id:id,viewer_id:viewer},{onConflict:'reel_id,viewer_id',ignoreDuplicates:true});
    if(error)throw error;
    if(viewer===uid())await loadReelViewCounts([id]);
  }catch(err){
    S.reelViewRecorded.delete(id);
    console.warn('Could not record reel view:',err.message);
  }
}

const initials = p => (p?.display_name || p?.username || 'V').slice(0,1).toUpperCase();
const name = p => p?.display_name || p?.username || 'Member';
const badge = p => p?.is_verified ? I('badge-check',16,'verify-icon verified-badge') : '';
function recentAccounts(){try{return JSON.parse(localStorage.getItem('vibra-recent-accounts')||'[]').filter(x=>typeof x==='string').slice(0,5);}catch{return [];}}
function rememberAccount(email){if(!email)return;try{localStorage.setItem('vibra-recent-accounts',JSON.stringify([email.toLowerCase(),...recentAccounts().filter(x=>x!==email.toLowerCase())].slice(0,5)));}catch{}}
function shareTargetMarkup(list,postId){return list.map(p=>`<button type="button" class="result-user share-person" data-action="share-to-user" data-id="${a(p.id)}" data-post="${a(postId)}">${avatar(p)}<span><strong>@${h(p.username)} ${badge(p)}</strong><small>${h(name(p))}</small></span>${I('send',19)}</button>`).join('')||'<p class="muted small">No matching users. Search by username.</p>';}
function mentionHtml(text){return h(text||'').replace(/(^|[^\w])@([a-z0-9_]{3,24})\b/gi,(_m,prefix,handle)=>`${prefix}<button type="button" class="mention-link" data-action="profile-username" data-username="${a(handle.toLowerCase())}">@${h(handle)}</button>`);}
function mentionPicker(input){
 const root=input.closest('.mention-root'),host=root?.querySelector('.mention-choices');if(!host)return;
 const before=input.value.slice(0,input.selectionStart||0),match=before.match(/(^|\s)@([a-z0-9_]{0,24})$/i);
 if(!match){host.innerHTML='';host.hidden=true;return;}
 const term=match[2].toLowerCase();const candidates=[...S.people.values()].filter(p=>p.id!==uid()&&p.username?.toLowerCase().startsWith(term)).slice(0,6);
 host.innerHTML=candidates.map(p=>`<button type="button" data-action="pick-mention" data-username="${a(p.username)}">${avatar(p,'xs')} <strong>@${h(p.username)}</strong> ${badge(p)}</button>`).join('');host.hidden=!candidates.length;
}

const getProfile = id => S.people.get(id) || (id === uid() ? S.me : null);
const dataImg = (path, alt='Photo', cls='') => `<img class="${cls}" data-private-path="${a(path)}" alt="${a(alt)}" loading="lazy" />`;
const dataVid = (path, cls='', autoplay=false) => `<video class="${cls}" data-private-path="${a(path)}" playsinline loop muted ${autoplay?'data-autoplay="1"':''} controls preload="metadata"></video>`;
const reelVideo = path => `<video class="reel-vid" data-private-path="${a(path)}" playsinline webkit-playsinline loop preload="metadata" disablepictureinpicture disableremoteplayback></video>`;
const avatar = (p, size='md', ring=false) => {
  const path = p?.avatar_path;
  const url = path && db ? db.storage.from('avatars').getPublicUrl(path).data.publicUrl : '';
  return `<span class="avatar avatar-${size} ${ring?'avatar-ring':''}" title="${a(p?.username || 'Profile')}">${url ? `<img src="${a(url)}" alt="${a(p?.username||'Profile')}" loading="lazy">` : `<span class="avatar-letter">${h(initials(p))}</span>`}</span>`;
};
const canCommentOn = id => {const p=getProfile(id); if(!p || id===uid())return true;return p.comment_privacy==='everyone'||!p.comment_privacy||(p.comment_privacy==='followers'&&S.following.get(id)==='accepted');};
const hasStory = id => Boolean(id && S.stories.some(st => st.user_id === id && new Date(st.expires_at) > new Date()));
const storyAvatar = (p, size='sm') => `<button type="button" class="avatar-story-button ${hasStory(p?.id)?'active-story':''}" data-action="${hasStory(p?.id)?'view-story':'profile'}" data-id="${a(p?.id||'')}" title="${hasStory(p?.id)?'View story':'Open profile'}">${avatar(p,size,hasStory(p?.id))}</button>`;
const installButton = cls => IS_NATIVE_ANDROID ? '' : `<button class="${cls}" type="button" data-action="install-app">${I('download',18)} <span>Install app</span></button>`;
const onError = e => { console.error(e); toast(friendlyAuthError(e), 'error'); };
function toast(message, kind='success') {
  const el=document.createElement('div'); el.className=`toast ${kind}`;
  el.innerHTML=`${I(kind==='error'?'circle-alert':'check-circle',18)}<span>${h(message)}</span>`;
  document.getElementById('toast-container').append(el); icons(); setTimeout(()=>el.remove(),4300);
}
function icons() { /* Icons are locally rendered as SVG; no CDN needed. */ }
function getUploadSuffix(file) {
  const map={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov'};
  return map[file.type] || null;
}
function validateFile(file, type='media') {
  const max=type==='avatar'?5:50;
  if(!getUploadSuffix(file) || (type==='avatar'&&!file.type.startsWith('image/'))) throw Error('Unsupported file format');
  if(file.size>max*1024*1024) throw Error(`File must be under ${max} MB`);
}
async function upload(file, bucket='media') {
  validateFile(file,bucket==='avatars'?'avatar':'media');
  const path=`${uid()}/${crypto.randomUUID()}.${getUploadSuffix(file)}`;
  const {error}=await db.storage.from(bucket).upload(path,file,{cacheControl:'3600',contentType:file.type,upsert:false});
  if(error) throw error;
  return path;
}
// Coalesce signed media URL lookups and only request media near the viewport.
const mediaPending=new Map();
let mediaBatchTimer=null,mediaObserver=null;
async function flushMediaBatch(){
 mediaBatchTimer=null;
 const owner=uid(),entries=[...mediaPending.entries()].filter(([,x])=>!x.started&&x.owner===owner);
 for(let i=0;i<entries.length;i+=40){
  const batch=entries.slice(i,i+40);batch.forEach(([,x])=>x.started=true);
  try{
   const {data,error}=await db.storage.from('media').createSignedUrls(batch.map(([,x])=>x.path),900);
   if(error)throw error;
   const byPath=new Map((data||[]).map(x=>[x.path,x]));
   for(let k=0;k<batch.length;k++){
    const [key,x]=batch[k],row=byPath.get(x.path);
    if(uid()!==x.owner||mediaPending.get(key)!==x||!row?.signedUrl||row.error){x.reject(Error('Media unavailable'));continue;}
    S.signed.set(x.path,{url:row.signedUrl,expires:Date.now()+840000});x.resolve(row.signedUrl);
   }
   while(S.signed.size>350)S.signed.delete(S.signed.keys().next().value);
  }catch(error){for(const [,x] of batch)x.reject(error);}
  finally{for(const [key,x] of batch)if(mediaPending.get(key)===x)mediaPending.delete(key);}
 }
}
function privateUrl(path){
 const owner=uid();if(!path||!owner)return Promise.reject(Error('Media unavailable'));
 const cached=S.signed.get(path);if(cached&&cached.expires>Date.now())return Promise.resolve(cached.url);
 const key=owner+':'+path,existing=mediaPending.get(key);if(existing)return existing.promise;
 let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});
 mediaPending.set(key,{owner,path,promise,resolve,reject,started:false});
 if(!mediaBatchTimer)mediaBatchTimer=setTimeout(flushMediaBatch,8);
 return promise;
}
function resetMediaCache(){
 clearTimeout(mediaBatchTimer);mediaBatchTimer=null;
 for(const x of mediaPending.values())x.reject(Error('Account changed'));
 mediaPending.clear();S.signed.clear();mediaObserver?.disconnect();mediaObserver=null;
}
async function loadMediaElement(el){
 if(!el.isConnected||el.dataset.hydrating||el.dataset.hydrated)return;
 el.dataset.hydrating='1';
 try{const url=await privateUrl(el.dataset.privatePath);if(el.isConnected){el.src=url;el.dataset.hydrated='1';}}
 catch{if(el.isConnected)el.classList.add('media-failed');}
 finally{delete el.dataset.hydrating;}
}
async function hydrateMedia(root=document){
 if(!db)return;
 const elements=[...root.querySelectorAll('[data-private-path]')];
 if(root===app||root===document){mediaObserver?.disconnect();mediaObserver=null;}
 if(!mediaObserver&&'IntersectionObserver' in window){
  mediaObserver=new IntersectionObserver(entries=>{
   for(const entry of entries)if(entry.isIntersecting){mediaObserver?.unobserve(entry.target);void loadMediaElement(entry.target);}
  },{rootMargin:'700px 0px'});
 }
 const immediate=[];
 for(const el of elements){
  if(el.dataset.hydrated||el.dataset.hydrating)continue;
  const rect=el.getBoundingClientRect();
  if(!mediaObserver||(rect.bottom>=-700&&rect.top<=innerHeight+700))immediate.push(loadMediaElement(el));
  else mediaObserver.observe(el);
 }
 installReelObserver();
 await Promise.allSettled(immediate);
}
function paint() { document.body.classList.toggle('light-theme', S.light); render(); }
function setAppHtml(markup) {
  const payload={kind:'html',html:markup};
  if(typeof window.__VIBRA_REACT_RENDER__==='function') window.__VIBRA_REACT_RENDER__(payload);
  else app.innerHTML=markup;
  window.VibraInstall?.refresh?.();
}
let previousFrame=null;
function render() {
  if (S.view==='reels' && !S.loading && document.querySelector('.app-shell.view-reels .reel-item')) captureReelPlayback();
  if (!ready) { renderSetup(); return; }
  if (!db) { renderSdkError(); return; }
  if (!S.user) { previousFrame=null;renderAuth();syncOverlayLayout(); return; }
  if (!S.me) { previousFrame=null;renderProfileLoading(); return; }
  const frame={
    kind:'app', view:S.view, loading:!!S.loading,
    sidebar:sidebar(), rightRail:rightRail(), screen:screen(), modal:modalMarkup(),
    meAvatar:avatar(S.me,'xs'), username:S.me?.username||'member', unread:unreadCount(), chatUnread:chatUnreadCount()
  };
  if(previousFrame&&Object.keys(frame).every(k=>frame[k]===previousFrame[k])&&document.querySelector('.app-shell')){syncOverlayLayout();return;}
  previousFrame=frame;
  if (typeof window.__VIBRA_REACT_RENDER__==='function') window.__VIBRA_REACT_RENDER__(frame);
  else {
    // Non-React fallback useful for integration diagnostics.
    app.innerHTML=`<div class="app-shell view-${S.view}">${frame.sidebar}<div class="center-panel"><header class="mobile-header"><button class="brand" data-action="nav" data-view="home">Vibra</button></header><div class="screen" id="screen">${frame.screen}</div></div>${frame.rightRail}${mobileNav()}<div id="modal-root">${frame.modal}</div></div>`;
  }
  icons(); restoreReelViewport(); syncOverlayLayout(); void hydrateMedia(app); installPostObserver(); mountGoogleAd(); window.VibraInstall?.refresh?.();
}
function sidebar() {
  const tabs=[['home','house','Home'],['search','search','Search'],['explore','compass','Explore'],['reels','clapperboard','Reels'],['messages','send','Messages'],['notifications','heart','Notifications'],['create','square-plus','Create'],['profile','circle-user-round','Profile']];
  return `<aside class="sidebar"><button class="brand" data-action="nav" data-view="home"><span class="brand-emblem">v.</span><span>vibra<span class="brand-dot">.</span></span></button>
    <div class="side-caption">YOUR SPACE, YOUR PEOPLE</div><nav class="side-nav">${tabs.map(([view,icon,label])=>`<button class="nav-item ${S.view===view?'active':''}" data-action="${view==='create'?'open-create':'nav'}" data-view="${view}">${I(icon,23)}<span>${label}</span>${view==='notifications'&&unreadCount()?`<b class="count-dot">${num(unreadCount())}</b>`:view==='messages'&&chatUnreadCount()?`<b class="count-dot">${num(chatUnreadCount())}</b>`:''}</button>`).join('')}</nav>
    <div class="sidebar-bottom">${installButton('nav-item install-nav')}<button class="nav-item" data-action="open-settings">${I('settings',23)}<span>Settings</span></button><button class="my-side" data-action="nav" data-view="profile">${avatar(S.me)}<span><strong>${h(name(S.me))}</strong><small>@${h(S.me?.username)}</small></span>${I('ellipsis',20)}</button></div></aside>`;
}
function mobileNav() {
  // The same navigation is present on every mobile section, including fullscreen Reels.
  const items=[['home','house','Home'],['explore','compass','Explore'],['create','square-plus','Create'],['reels','clapperboard','Reels'],['profile','circle-user-round','Profile']];
  return `<nav class="mobile-bottom" aria-label="Primary navigation">${items.map(([v,ic,label])=>`<button type="button" class="${S.view===v?'active':''}" data-action="${v==='create'?'open-create':'nav'}" data-view="${v}" aria-label="${label}" title="${label}" ${S.view===v?'aria-current="page"':''}>${v==='profile'?avatar(S.me,'xs'):I(ic,24)}</button>`).join('')}</nav>`;
}
function rightRail() {
  if(['messages','reels'].includes(S.view)) return `<aside class="right-rail rail-clean"><div class="rail-brand"><span class="gradient-orb"></span><h3>Find your people.</h3><p>Stay close to the moments that matter.</p></div></aside>`;
  return `<aside class="right-rail"><div class="rail-profile">${avatar(S.me,'lg')}<span><strong>${h(S.me?.username)}</strong><small>${h(name(S.me))}</small></span><button class="text-link" data-action="open-settings">Edit</button></div>
    <div class="rail-title"><strong>People you might like</strong><button data-action="nav" data-view="search">See all</button></div>
    <div class="recommendations">${S.suggestions.slice(0,5).map(p=>`<div class="person-suggest"><button data-action="profile" data-id="${p.id}">${avatar(p)}<span><strong>${h(p.username)}</strong><small>${h(p.display_name || 'Discover someone new')}</small></span></button><button class="tiny-follow" data-action="follow" data-id="${p.id}">Follow</button></div>`).join('')||'<p class="muted small">Find more people in Search.</p>'}</div>
    <div class="rail-footer">About · Help · Privacy · Terms<br>© ${new Date().getFullYear()} Vibra Social</div></aside>`;
}
function unreadCount() { return S.activityUnread; }
function chatUnreadCount() { return S.chatUnread; }
function screen() {
  if(suspended()&&S.view!=='notifications')return `<div class="content-page mod-panel">${moderationNotice()}<button class="outline-btn" data-action="open-settings">Settings</button><button class="outline-btn" data-action="logout">Sign out</button></div>`;
  if(S.loading) return `<div class="loading-content"><div class="spinner"></div><p>Finding your moments...</p></div>`;
  switch(S.view){
    case 'home': return homeMarkup();
    case 'explore': return exploreMarkup();
    case 'reels': return reelsMarkup();
    case 'profile': return profileMarkup();
    case 'messages': return messagesMarkup();
    case 'notifications': return notificationsMarkup();
    case 'search': return searchMarkup();
    default: return homeMarkup();
  }
}
function homeMarkup() {
  const feed=S.feed.filter(p=>S.feedMode==='all'||p.user_id===uid()||S.following.get(p.user_id)==='accepted');
  // Stories start the Home feed immediately. No greeting banner or decorative star.
  return `<div class="feed-page"><div class="feed-layout"><div class="feed-col"><section class="story-card"><div class="story-head"><strong>Stories</strong><span>24 hours</span></div><div class="stories-track"><div class="story-tile own-story"><button type="button" data-action="${hasStory(uid())?'view-story':'open-create'}" data-id="${uid()}" data-type="story" class="story-avatar-hit ${hasStory(uid())?'has-story':''}">${avatar(S.me,'story',hasStory(uid()))}</button><button type="button" class="story-add" data-action="open-create" data-type="story" title="Add story">${I('plus',14)}</button><small>Your story</small></div>${storyProfiles().filter(p=>p.id!==uid()).map(item=>`<button class="story-tile" data-action="view-story" data-id="${item.id}"><span class="story-ring">${avatar(item,'story')}</span><small>${h(item.username)}</small></button>`).join('')}</div></section>
      <div class="feed-switch"><button data-action="feed-filter" data-filter="all" class="${S.feedMode==='all'?'on':''}">For you</button><button data-action="feed-filter" data-filter="following" class="${S.feedMode==='following'?'on':''}">Following</button><span class="feed-switch-end">${I('sliders-horizontal',17)}</span></div>
      <section class="post-list">${sponsorCards()}${googleAdContainer()}${feed.length?feed.map(postCard).join(''):S.feedPending?'<div class="loading-content"><div class="spinner"></div><p>Loading posts…</p></div>':S.feedError?`<div class="loading-content"><p>${h(S.feedError)}</p><button class="primary-btn" data-action="nav" data-view="home">Retry feed</button></div>`:emptyState('image','Your feed starts here','Share your first post or follow someone to see their moments.','Explore posts','explore')}</section></div></div></div>`;
}
function storyProfiles() {
  const seen=new Set(); return S.stories.filter(st=>{if(seen.has(st.user_id))return false; seen.add(st.user_id);return true;}).map(st=>getProfile(st.user_id)||{id:st.user_id,username:'member'});
}
function postCard(p) {
  const person=getProfile(p.user_id)||{}; const count=p.likeCount||0;
  const media=p.media||[]; const first=media[p.slide||0];
  return `<article class="post-card" data-post-id="${p.id}">${pendingPost(p.id)?'<div class="mod-pending-label">Only you can see this · under review</div>':''}<div class="post-head"><div class="post-author">${storyAvatar(person,'sm')}<button type="button" class="post-author-name" data-action="profile" data-id="${p.user_id}"><span><strong>${h(person.username||'member')} ${badge(person)}</strong><small>${h(p.location||'')} ${p.location?' · ':''}${niceTime(p.created_at)} ago</small></span></button></div><button class="icon-btn" data-action="post-options" data-id="${p.id}">${I('ellipsis',23)}</button></div>
    <div class="post-media">${first?(first.media_type==='video'?(p.is_reel?`<div class="feed-reel-preview">${reelVideo(first.storage_path).replace('class="reel-vid"','class="post-main-video feed-reel-video"')}<button class="feed-reel-open" data-action="open-reel" data-id="${a(p.id)}" aria-label="Watch this reel in Reels">${I('play',28)}<span>Watch Reel</span></button>${reelViewMarkup(p.id,'feed-reel-views')}</div>`:dataVid(first.storage_path,'post-main-video')):dataImg(first.storage_path,`Post by ${person.username}`,'post-main-img')):`<div class="post-media-missing">${I('image-off',36)}</div>`}${media.length>1?`<div class="media-pips">${media.map((_,i)=>`<span class="${i===(p.slide||0)?'selected':''}"></span>`).join('')}</div>${p.slide?`<button class="media-prev" data-action="slide" data-id="${p.id}" data-dir="-1">${I('chevron-left',18)}</button>`:''}${(p.slide||0)<media.length-1?`<button class="media-next" data-action="slide" data-id="${p.id}" data-dir="1">${I('chevron-right',18)}</button>`:''}`:''}</div>
    <div class="post-actions"><button title="Like" class="icon-btn ${p.liked?'is-liked':''}" data-action="like" data-id="${p.id}">${I('heart',25)}</button><button title="Comment" class="icon-btn" data-action="comments" data-id="${p.id}">${I('message-circle',24)}</button><button title="Share" class="icon-btn" data-action="share" data-id="${p.id}">${I('send',23)}</button><span class="spacer"></span><button title="Save" class="icon-btn ${S.saved.has(p.id)?'is-saved':''}" data-action="save" data-id="${p.id}">${I('bookmark',25)}</button></div>
    <div class="post-copy"><strong>${num(count)} ${count===1?'like':'likes'}</strong>${p.is_reel?reelViewMarkup(p.id,'post-reel-views'):''}${p.user_id===uid()?`<button type="button" class="insights-inline" data-action="post-insights" data-id="${p.id}">${I('eye',15)} View insights</button>`:''}<p><button data-action="profile" data-id="${p.user_id}" class="inline-user">${h(person.username||'member')}</button> ${captionHtml(p.caption)}</p><button class="comment-link" data-action="comments" data-id="${p.id}">View comments${p.commentCount?' · '+num(p.commentCount):''}</button></div>
    ${canCommentOn(p.user_id)?`<form class="quick-comment" data-form="comment" data-post-id="${p.id}"><div class="mention-root"><input name="body" data-mention-input="1" placeholder="Add a comment... @friend" maxlength="1000" required aria-label="Add a comment" autocomplete="off"/><div class="mention-choices" hidden></div></div><button type="submit">Post</button></form>`:'<div class="comment-closed">Comments are limited by this account.</div>'}</article>`;
}
function captionHtml(c) { return mentionHtml(c||'').replace(/(^|\s)(#[\w]+)/g,(_m,w,t)=>`${w}<button class="hashtag" data-action="tag" data-tag="${a(t)}">${t}</button>`).replace(/\n/g,'<br>'); }
function emptyState(icon,title,desc,button,view) {
  return `<div class="empty-state"><div class="empty-icon">${I(icon,35)}</div><h2>${h(title)}</h2><p>${h(desc)}</p>${button?`<button class="primary-btn" data-action="nav" data-view="${view}">${h(button)}</button>`:''}</div>`;
}
function exploreMarkup() {
  return `<div class="content-page"><div class="section-heading"><div><p class="eyebrow">FIND YOUR NEXT FAVORITE</p><h1>Explore<span class="brand-dot">.</span></h1><p>Discover the stories everyone's sharing.</p></div><button class="rounded-icon" data-action="nav" data-view="search">${I('search')}</button></div>
    <div class="discover-top">${I('sparkles',20)} <span>Fresh perspectives, new people, infinite inspiration.</span></div>
    <div class="explore-grid">${S.explore.length?S.explore.map((p,i)=>{const m=p.media?.[0];return `<button class="explore-item ${i%9===2?'feature':''}" data-action="${p.is_reel?'open-reel':'comments'}" data-id="${p.id}">${m?(m.media_type==='video'?dataVid(m.storage_path,'tile-media'):dataImg(m.storage_path,'Explore photo','tile-media')):''}<span class="tile-overlay">${I('heart',18)} ${num(p.likeCount||0)} &nbsp; ${I('message-circle',18)} ${num(p.commentCount||0)}</span>${p.is_reel?reelViewMarkup(p.id,'tile-views'):''}${p.is_reel?`<i class="tile-reel">${I('clapperboard',21)}</i>`:''}</button>`}).join(''):emptyState('compass','Nothing to explore yet','The community will come alive when members start sharing.','Create a post','home')}</div></div>`;
}
function reelItemMarkup(p){
  const pers=getProfile(p.user_id)||{};
  const media=p.media?.find(m=>m.media_type==='video');
  const hashtags=reelTagList(p.caption).slice(0,4);
  return `<article class="reel-item" data-reel-id="${a(p.id)}"><div class="reel-video">${media?reelVideo(media.storage_path):''}<div class="reel-shade"></div>${reelViewMarkup(p.id,'reel-player-views')}<button type="button" class="reel-tap-target" data-action="toggle-reel" data-id="${a(p.id)}" aria-label="Play or pause reel"></button><div class="reel-state" aria-hidden="true">${I('play',44)}<small>Tap to play with sound</small></div><div class="reel-info"><button data-action="profile" data-id="${a(p.user_id)}" class="reel-user">${avatar(pers,'sm')}<strong>@${h(pers.username)} ${badge(pers)}</strong></button><p>${captionHtml(p.caption)}</p>${hashtags.length?`<div class="reel-related-tags">${hashtags.map(tag=>`<button type="button" data-action="reel-tag" data-tag="${a(tag)}">#${h(tag)}</button>`).join('')}</div>`:''}</div><div class="reel-actions"><button aria-label="Reel options" data-action="post-options" data-id="${a(p.id)}">${I('ellipsis',25)}</button><button aria-label="Like reel" data-action="like" data-id="${a(p.id)}" class="${p.liked?'is-liked':''}">${I('heart',27)}<span>${num(p.likeCount||0)}</span></button><button aria-label="Comment on reel" data-action="comments" data-id="${a(p.id)}">${I('message-circle',27)}<span>${num(p.commentCount||0)}</span></button><button aria-label="Share reel" data-action="share" data-id="${a(p.id)}">${I('send',27)}</button><button aria-label="Save reel" data-action="save" data-id="${a(p.id)}" class="${S.saved.has(p.id)?'is-saved':''}">${I('bookmark',27)}</button></div></div></article>`;
}
function reelsMarkup() {
  const related=currentReelTags();
  return `<div class="reels-page"><header class="reels-top"><button type="button" class="reels-back" data-action="nav" data-view="home" aria-label="Back to home">${I('arrow-left',23)}</button><h1>Reels ${S.reelTag?`<small>#${h(S.reelTag)}</small>`:''}</h1><button class="reels-create" data-action="open-create" data-type="reel" aria-label="Create a reel">${I('plus',23)}</button></header>
  <div class="reel-discovery" aria-label="Explore Reels by hashtag"><button class="${!S.reelTag?'selected':''}" data-action="reel-tag" data-tag="">For you</button>${related.filter(tag=>tag!==S.reelTag).slice(0,3).map(tag=>`<button data-action="reel-tag" data-tag="${a(tag)}">#${h(tag)}</button>`).join('')}${S.reelTag?`<button class="selected" data-action="reel-tag" data-tag="${a(S.reelTag)}">#${h(S.reelTag)}</button>`:''}</div>
  <div class="reel-scroll" aria-label="Recommended reels feed">${S.reels.length?S.reels.map(reelItemMarkup).join(''):emptyState('clapperboard',S.reelTag?'No matching reels':'No reels yet',S.reelTag?'Try another hashtag or browse For you.':'Be the first to publish a video reel.','Go home','home')}</div></div>`;
}
function profileMarkup() {
  const p=S.viewUser ? getProfile(S.viewUser) : S.me;
  if(!p) return emptyState('user-x','Profile unavailable','This account may have been deleted.','Home','home');
  const own=p.id===uid(); const relation=S.following.get(p.id);
  const posts=[...S.posts.values()].filter(post=>post.user_id===p.id);
  const privateLocked=p.is_private && !own && relation!=='accepted';
  const visible=S.profileTab==='saved'&&own ? [...S.posts.values()].filter(x=>S.saved.has(x.id)) : S.profileTab==='reels'?posts.filter(x=>x.is_reel):posts;
  return `<div class="content-page profile-page"><div class="profile-cover"><div class="cover-orb one"></div><div class="cover-orb two"></div><span class="cover-label">COLLECT MOMENTS • MAKE MEMORIES</span></div>
    ${own&&(S.accountModeration?.strikes||suspended())?moderationNotice():''}<div class="profile-info"><div class="profile-avatar">${storyAvatar(p,'xl')}</div><div class="profile-metadata"><div class="profile-title"><div><h1>${h(p.display_name||p.username)} ${p.is_private?I('lock',17):''}</h1><p>@${h(p.username)} ${badge(p)}</p></div><div class="profile-buttons">${own?`<button class="outline-btn" data-action="edit-profile">${I('pencil',17)} Edit profile</button><button class="rounded-icon" data-action="open-settings">${I('settings',21)}</button>`:`<button class="${relation==='accepted'?'outline-btn':'primary-btn'}" data-action="follow" data-id="${p.id}">${I(relation==='accepted'?'user-check':relation==='pending'?'clock':'user-plus',17)} ${relation==='accepted'?'Following':relation==='pending'?'Requested':'Follow'}</button><button class="outline-btn" data-action="dm-user" data-id="${p.id}">${I('send',17)} Message</button><button class="rounded-icon" data-action="profile-options" data-id="${p.id}">${I('ellipsis')}</button>`}</div></div>
      <div class="profile-stats"><span><b>${num(privateLocked?0:posts.length)}</b> posts</span><button data-action="follow-list" data-id="${p.id}" data-type="followers"><b>${num(p.followersCount||0)}</b> followers</button><button data-action="follow-list" data-id="${p.id}" data-type="following"><b>${num(p.followingCount||0)}</b> following</button></div>
      <div class="profile-bio"><p>${h(p.bio||'Sharing little pieces of life ✨')}</p>${p.website?`<a href="${a(safeLink(p.website))}" target="_blank" rel="noopener noreferrer">${I('link',15)} ${h(p.website)}</a>`:''}</div></div></div>
    ${privateLocked?`<div class="private-profile">${I('lock-keyhole',34)}<h3>This account is private</h3><p>Follow to see photos and videos.</p></div>`:`<div class="profile-tabs"><button class="${S.profileTab==='posts'?'selected':''}" data-action="profile-tab" data-tab="posts">${I('grid-3x3',17)} POSTS</button><button class="${S.profileTab==='reels'?'selected':''}" data-action="profile-tab" data-tab="reels">${I('clapperboard',17)} REELS</button>${own?`<button class="${S.profileTab==='saved'?'selected':''}" data-action="profile-tab" data-tab="saved">${I('bookmark',17)} SAVED</button>`:''}</div><div class="profile-grid">${visible.length?visible.map(post=>{const m=post.media?.[0];return `<button data-action="${pendingPost(post.id)?'comments':post.is_reel?'open-reel':'comments'}" data-id="${post.id}">${m?(m.media_type==='video'?dataVid(m.storage_path,'tile-media'):dataImg(m.storage_path,'Post photo','tile-media')):''}${pendingPost(post.id)?'<span class="mod-pending-label">Under review · only you</span>':''}<span class="tile-overlay">${I('heart',17)} ${num(post.likeCount||0)}</span>${post.is_reel?reelViewMarkup(post.id,'tile-views'):''}${post.is_reel?`<i class="tile-reel">${I('clapperboard',21)}</i>`:''}</button>`}).join(''):`<div class="grid-empty">${I('camera',32)}<h3>No posts to show</h3><p>When moments are shared, they’ll appear here.</p></div>`}</div>`}</div>`;
}
function safeLink(s) { try { const u=new URL(s.startsWith('http')?s:`https://${s}`); return ['https:','http:'].includes(u.protocol)?u.href:'#'; } catch { return '#'; } }
function searchMarkup() {
  return `<div class="content-page search-page"><div class="section-heading"><div><p class="eyebrow">THE WORLD IS WIDE</p><h1>Search<span class="brand-dot">.</span></h1><p>People, captions, and hashtags to explore.</p></div></div>
    <div class="large-search">${I('search',22)}<input id="searchbox" placeholder="Search people, posts, hashtags..." value="${a(S.searchText)}" autocomplete="off"/><span>⌘ K</span></div>
    <div id="search-results">${searchResultsMarkup()}</div></div>`;
}
function searchResultsMarkup() {
  if(!S.searchText.trim()) return `<div class="search-intro">${I('search-check',36)}<h3>What inspires you?</h3><p>Try a username or #hashtag to find moments worth keeping.</p></div>`;
  return `<h3 class="result-heading">People</h3><div class="result-list">${S.searchResults.map(p=>`<button class="result-user" data-action="profile" data-id="${p.id}">${avatar(p,'lg')}<span><strong>${h(p.username)} ${badge(p)}</strong><small>${h(name(p))}</small></span>${I('chevron-right',19)}</button>`).join('')||'<p class="muted">No matching people.</p>'}</div><h3 class="result-heading">Posts</h3><div class="explore-grid search-grid">${S.searchPosts.map(p=>{const m=p.media?.[0];return `<button class="explore-item" data-action="${p.is_reel?'open-reel':'comments'}" data-id="${p.id}">${m?(m.media_type==='video'?dataVid(m.storage_path,'tile-media'):dataImg(m.storage_path,'Post photo','tile-media')):''}${p.is_reel?reelViewMarkup(p.id,'tile-views'):''}</button>`}).join('')||'<p class="muted">No matching captions.</p>'}</div>`;
}
function notificationsMarkup() {
  const activity=S.notifications.filter(n=>n.kind!=='message');
  return `<div class="content-page notifications-page"><div class="section-heading"><div><p class="eyebrow">THE LITTLE THINGS</p><h1>Activity<span class="brand-dot">.</span></h1><p>All the love, all in one place.</p></div><button class="outline-btn" data-action="read-all">${I('check-check',17)} Mark read</button></div>
    <div class="activity-list">${activity.length?activity.map(n=>{
      const p=getProfile(n.actor_id)||{}; const system={moderation_hidden:'Your content is temporarily hidden for review.',moderation_removed:'Your content has been permanently removed following review.',moderation_restored:'Your content has been approved and restored.',account_suspended:'Your account has been suspended for three months.',support_reply:'Vibra Support has updated your ticket.'};if(system[n.kind])return `<div class="activity-item ${n.is_read?'':'unread'}"><button class="activity-person" data-action="${n.kind==='support_reply'?'support-open':'account-status'}" data-notification="${n.id}"><span class="mod-system-icon">${I('shield-check',24)}</span><span><strong>Vibra</strong> ${h(system[n.kind])}<small>${niceTime(n.created_at)} ago</small></span></button></div>`; const messages={like:'liked your post',comment:'commented on your post',follow:'followed you',follow_request:'requested to follow you',follow_accept:'accepted your follow request',message:'sent you a message',mention:'mentioned you',story_mention:'mentioned you in a story',story_like:'liked your story',friend_joined:'is new to Vibra and connected to someone you follow'};
      const go=['like','comment','mention'].includes(n.kind)?'notification-post':['story_like','story_mention'].includes(n.kind)?'notification-story':'profile';
      return `<div class="activity-item ${n.is_read?'':'unread'}"><button class="activity-person" data-action="${go}" data-id="${n.target_id||n.actor_id}" data-actor="${n.actor_id}" data-notification="${n.id}" data-kind="${n.kind}">${avatar(p,'md')}<span><strong>${h(p.username||'someone')} ${badge(p)}</strong> ${h(messages[n.kind]||'interacted with you')}<small>${niceTime(n.created_at)} ago</small></span></button>${n.kind==='follow_request'?`<button class="primary-btn btn-small" data-action="accept-follow" data-id="${n.actor_id}">Confirm</button>`:n.kind==='follow'&&S.relationsLoaded&&!S.following.has(n.actor_id)&&!S.blocked.has(n.actor_id)&&!suspended()?`<button class="followback-btn" data-action="follow-back" data-id="${a(n.actor_id)}" ${S.followBackBusy?.has(n.actor_id)?'disabled':''}>Follow back</button>`:I('chevron-right',18,'activity-arrow')}</div>`;
    }).join(''):emptyState('heart','All quiet for now','When people interact with you, you’ll see it here.','','')}</div></div>`;
}
function sharedMessage(postId){
 const p=S.posts.get(postId),media=p?.media?.[0],author=getProfile(p?.user_id);
 if(!p)return `<div class="dm-shared-unavailable">${I('lock',16)} Shared post unavailable or private</div>`;
 return `<button type="button" class="dm-shared-card" data-action="open-shared-post" data-id="${a(postId)}">${media?(media.media_type==='video'?dataVid(media.storage_path,'dm-shared-thumb'):dataImg(media.storage_path,'Shared post','dm-shared-thumb')):''}<span class="dm-share-copy"><strong>${p.is_reel?'Shared reel':'Shared post'}</strong><small>@${h(author?.username||'member')} ${badge(author)}</small><em>Tap to view</em></span>${I('chevron-right',18)}</button>`;
}
function dmClock(value){return new Date(value).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});}
function dmSameGroup(current,previous){return Boolean(previous&&previous.sender_id===current.sender_id&&new Date(current.created_at).toDateString()===new Date(previous.created_at).toDateString()&&new Date(current.created_at)-new Date(previous.created_at)<120000);}
function dmDayDivider(m,index){const d=new Date(m.created_at),prev=S.messages[index-1];if(prev&&new Date(prev.created_at).toDateString()===d.toDateString())return '';const today=new Date(),yesterday=new Date();yesterday.setDate(today.getDate()-1);const label=d.toDateString()===today.toDateString()?'Today':d.toDateString()===yesterday.toDateString()?'Yesterday':d.toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});return `<div class="dm-day-divider"><span>${h(label)}</span></div>`;}

function dmStatus(m){return m.read_at?'seen':m.delivered_at?'delivered':'sent';}
function dmTick(m){const state=dmStatus(m),double=state!=='sent';return `<span class="dm-tick ${state}" title="${state}" aria-label="${state}"><svg viewBox="0 0 22 16" width="20" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${double?'M1 8l4 4L15 2M7 10l2 2L19 2':'M3 8l4 4L17 2'}"/></svg></span>`;}
function dmDateTime(value){return value?new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}):'Not yet';}
function canDeleteEveryone(m){return Boolean(m&&m.sender_id===uid()&&(!m.read_at||Date.now()<=new Date(m.read_at).getTime()+86400000));}
function dmSelect(id){if(S.view!=='messages'||!S.activeChat||!S.messages.some(m=>m.id===id))return;S.selectedMessage=id;refreshDmSelection();}
function dmClearSelection(){S.selectedMessage=null;refreshDmSelection();}
function refreshDmSelection(){const sc=document.getElementById('chat-scroll'),top=sc?.scrollTop,input=document.querySelector('.chat-compose input[name=body]'),draft=input?.value;render();const next=document.getElementById('chat-scroll'),field=document.querySelector('.chat-compose input[name=body]');if(next&&top!=null)next.scrollTop=top;if(field&&draft!=null)field.value=draft;}
function dmActionHeader(partner){
 const selected=S.messages.find(x=>x.id===S.selectedMessage);
 if(!selected)return `<div class="chat-header"><button class="back-chat" aria-label="Back to messages" data-action="close-chat">${I('arrow-left',22)}</button><button class="chat-peer" data-action="profile" data-id="${a(partner?.id)}">${avatar(partner,'md')}<span><strong>${h(name(partner))} ${badge(partner)}</strong><small>@${h(partner?.username)}</small></span></button><button class="dm-profile-action" data-action="profile" data-id="${a(partner?.id)}" aria-label="View profile" title="View profile">${I('user',21)}</button></div>`;
 return `<div class="chat-header dm-selection-header"><button class="dm-profile-action" data-action="dm-clear-selection" aria-label="Cancel selection">${I('arrow-left',22)}</button><span class="dm-selection-count">1 selected</span><button class="dm-profile-action" data-action="dm-message-info" data-id="${a(selected.id)}" aria-label="Message info" title="Message info"><svg width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" fill="none"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v1" stroke-linecap="round"/></svg></button><button class="dm-profile-action dm-delete-action" data-action="dm-message-delete" data-id="${a(selected.id)}" aria-label="Delete message" title="Delete message"><svg width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/></svg></button></div>`;
}

function messagesMarkup() {
  const active=S.conversations.find(c=>c.id===S.activeChat);
  const requests=S.conversations.filter(c=>c.status==='pending'&&c.recipient_id===uid());
  const threads=S.conversations.filter(c=>S.inboxTab==='requests'?c.status==='pending'&&c.recipient_id===uid():!(c.status==='pending'&&c.recipient_id===uid())&&c.status!=='declined');
  const partner=active?getProfile(active.created_by===uid()?active.recipient_id:active.created_by):null;
  return `<div class="messages-page" data-chat-id="${a(active?.id||'')}"><div class="inbox-list"><div class="inbox-head"><div><span class="eyebrow">YOUR CONVERSATIONS</span><h1>Messages</h1></div><button class="rounded-icon dm-new-chat" aria-label="New message" title="New message" data-action="new-chat">${I('square-pen',22)}</button></div><div class="inbox-tabs"><button class="${S.inboxTab==='chats'?'selected':''}" data-action="inbox-tab" data-tab="chats">Messages</button><button class="${S.inboxTab==='requests'?'selected':''}" data-action="inbox-tab" data-tab="requests">Requests ${requests.length?`<b>${requests.length}</b>`:''}</button></div><div class="inbox-filter">${I('search',19)}<input placeholder="Search messages" aria-label="Search conversations" id="chat-filter" /></div><div id="chat-list">${threads.length?threads.map(c=>{
    const id=c.created_by===uid()?c.recipient_id:c.created_by; const p=getProfile(id)||{};
    const sum=S.chatSummaries.get(c.id),last=sum?.last,excerpt=last?(last.shared_post_id?'Shared a post/reel':last.media_type?'Sent a photo or video':last.body||'New message'):null;
    return `<button class="thread-item ${S.activeChat===c.id?'selected':''} ${sum?.unread?'has-unread':''}" data-action="open-chat" data-id="${c.id}" data-username="${a((p.username||'')+' '+name(p))}">${avatar(p,'lg')}<span class="dm-thread-copy"><strong>${h(name(p))} ${badge(p)}</strong><small class="thread-preview">${excerpt?`${last.sender_id===uid()?'You: ':''}${h(excerpt.slice(0,100))}`:c.status==='pending'?'Message request':`@${h(p.username)}`}</small></span><span class="dm-thread-meta">${last?`<time datetime="${a(last.created_at)}">${h(niceTime(last.created_at))}</time>`:'' }${sum?.unread?`<b class="dm-unread-count">${Math.min(99,sum.unread)}</b>`:''}</span></button>`;
  }).join(''):`<div class="empty-thread">${I('send',30)}<p>${S.inboxTab==='requests'?'No message requests.':'No chats yet.'}</p>${S.inboxTab==='chats'?'<button class="text-link" data-action="new-chat">Start a conversation</button>':''}</div>`}</div></div>
    <div class="chat-panel">${active?`${dmActionHeader(partner)}${active.status==='pending'?`<div class="request-banner">${active.recipient_id===uid()?`<p>Message request · Reply to ${h(name(partner))} to automatically accept, or use Accept/Decline.</p><div><button class="primary-btn btn-small" data-action="request-decision" data-id="${active.id}" data-status="accepted">Accept</button><button class="outline-btn btn-small" data-action="request-decision" data-id="${active.id}" data-status="declined">Decline</button></div>`:`<p>Request pending · ${h(name(partner))} has not accepted your message yet.</p>`}</div>`:''}<div class="chat-scroll" id="chat-scroll">${S.messages.length?S.messages.map((m,index)=>`${dmDayDivider(m,index)}<div class="message-row ${m.sender_id===uid()?'mine':'theirs'} ${dmSameGroup(m,S.messages[index-1])?'grouped':''}"><div class="message-bubble ${S.selectedMessage===m.id?'dm-selected':''}" data-message-id="${a(m.id)}" tabindex="0" aria-label="Message; hold to select">${m.shared_post_id?sharedMessage(m.shared_post_id):''}${m.media_path?(m.media_type==='video'?dataVid(m.media_path,'chat-media'):dataImg(m.media_path,'Chat attachment','chat-media')):''}${m.body?`<p>${mentionHtml(m.body)}</p>`:''}<div class="dm-bubble-meta"><time datetime="${a(m.created_at)}">${h(dmClock(m.created_at))}</time>${m.sender_id===uid()?dmTick(m):''}</div></div></div>`).join(''):`<div class="chat-welcome">${avatar(partner,'xl')}<h3>${h(name(partner))}</h3><p>Say hello and start a conversation.</p></div>`}</div>${active.status==='accepted'||(active.status==='pending'&&(active.recipient_id===uid()||(active.created_by===uid()&&!S.messages.length)))?`<form class="chat-compose" data-form="message" data-chat-id="${a(active.id)}"><label class="chat-attach" title="Attach photo or video" aria-label="Attach photo or video">${I('image-plus',22)}<input type="file" id="chat-attachment" accept="image/*,video/mp4,video/webm,video/quicktime" hidden></label><input name="body" placeholder="Write a message…" aria-label="Write a message" autocomplete="off" maxlength="4000" /><button class="send-btn" type="submit" aria-label="Send message">${I('send',19)}</button></form><div class="attachment-caption" id="chat-file-label"></div>`:`<div class="chat-disabled">${active.recipient_id===uid()?'Reply to accept automatically.':'Waiting for request approval.'}</div>`}`:`<div class="no-chat">${I('messages-square',44)}<h2>Your messages</h2><p>Send private photos and messages to your people.</p><button class="primary-btn" data-action="new-chat">${I('send',18)} Send message</button></div>`}</div></div>`;
}
function showReelPlaybackState(video, blocked=false) {
  const card=video?.closest('.reel-item');
  if(!card)return;
  card.classList.toggle('reel-paused',video.paused);
  card.classList.toggle('reel-needs-play',blocked && video.paused);
  const label=card.querySelector('.reel-state small');
  if(label) label.textContent=blocked?'Tap to play with sound':'Tap to resume';
}
async function tryPlayReel(video) {
  if(!video||!video.isConnected||S.view!=='reels'||S.modal||!video.src)return;
  const id=video.closest('[data-reel-id]')?.dataset.reelId;
  if(S.reelPausedByUser.has(id)||(S.reelActiveId&&S.reelActiveId!==id))return;
  video.muted=false; // Never silently mute a reel to bypass autoplay restrictions.
  video.volume=1;
  try { await video.play(); showReelPlaybackState(video,false); }
  catch(e){ showReelPlaybackState(video,true); }
}
function toggleReel(id){
  const card=[...document.querySelectorAll('.reel-item')].find(item=>item.dataset.reelId===id);
  const video=card?.querySelector('video.reel-vid');
  if(!video)return;
  if(video.paused){S.reelPausedByUser.delete(id);void tryPlayReel(video);}
  else{S.reelPausedByUser.add(id);video.pause();showReelPlaybackState(video,false);}
}
function installReelObserver() {
  if(S.reelObserver)S.reelObserver.disconnect();
  if(S.view!=='reels')return;
  if(S.modal){document.querySelectorAll('video.reel-vid').forEach(v=>v.pause());return;}
  const videos=[...document.querySelectorAll('video.reel-vid')];
  videos.forEach(video=>{
    const id=video.closest('[data-reel-id]')?.dataset.reelId;
    video.muted=false;
    if(!video.dataset.reelBound){
      video.dataset.reelBound='1';
      video.addEventListener('pause',()=>{
        clearTimeout(video._vibraViewTimer);
        showReelPlaybackState(video,false);
      });
      video.addEventListener('playing',()=>{
        showReelPlaybackState(video,false);
        clearTimeout(video._vibraViewTimer);
        video._vibraViewTimer=setTimeout(()=>{
          // Scrolling past a Reel or a blocked autoplay does not count as a video view.
          if(S.view==='reels' && !S.modal && S.reelActiveId===id &&
             !video.paused && video.isConnected && !document.hidden)
            void recordReelView(id);
        },2000);
      });
      video.addEventListener('loadedmetadata',()=>{
        const seconds=Number(S.reelProgress.get(id)||0);
        if(seconds>0.3 && Number.isFinite(video.duration) && video.duration>0){
          // Resume the precise playback time, except where the video has ended.
          video.currentTime=seconds<video.duration-0.3?seconds:0;
        }
      });
      video.addEventListener('timeupdate',()=>{
        if(id!==S.reelActiveId || !Number.isFinite(video.currentTime))return;
        S.reelProgress.set(id,video.currentTime);
        if(video.currentTime>=3 && !S.reelTracking.has(id)){
          S.reelTracking.add(id);learnFromReel(id,1);
        }
        if(Date.now()-S.reelLastLocalSave>3200){S.reelLastLocalSave=Date.now();storeReelState({remote:true});}
      });
      video.addEventListener('loadeddata',()=>{
        const b=video.getBoundingClientRect();
        if(id===S.reelActiveId&&b.top>=-innerHeight*.25&&b.top<innerHeight*.75)void tryPlayReel(video);
      });
    }
    showReelPlaybackState(video,false);
  });
  if(!('IntersectionObserver' in window)){
    const active=videos.find(v=>v.closest('[data-reel-id]')?.dataset.reelId===S.reelActiveId)||videos[0];
    if(active)void tryPlayReel(active);
    return;
  }
  S.reelObserver=new IntersectionObserver(entries=>{
    for(const entry of entries){
      const video=entry.target;
      const id=video.closest('[data-reel-id]')?.dataset.reelId;
      if(entry.isIntersecting&&entry.intersectionRatio>=.68){
        if(S.reelActiveId!==id){
          S.reelActiveId=id;
          storeReelState({remote:true});
        }
        for(const other of videos)if(other!==video&&!other.paused)other.pause();
        void tryPlayReel(video);
        if(id)markPostSeen(id).catch(console.warn);
        const index=S.reels.findIndex(r=>r.id===id);
        if(index>=S.reels.length-5)void loadMoreReels();
      }else if(!video.paused)video.pause();
    }
  },{root:document.querySelector('.reel-scroll'),threshold:[0,.68]});
  videos.forEach(video=>S.reelObserver.observe(video));
}
// ────────── Modal UI ──────────
function peopleInsightMarkup(people, fallback) {
  return `<div class="insights-people">${people.length?people.map(p=>`<button type="button" class="insight-person" data-action="profile" data-id="${a(p.id)}">${avatar(p,'sm')}<span><strong>@${h(p.username)}</strong><small>${h(name(p))}</small></span>${I('chevron-right',16)}</button>`).join(''):`<p class="muted small">${h(fallback)}</p>`}</div>`;
}
function resetModerationState(){S.staffOwner=false;S.dashboardRequest=(S.dashboardRequest||0)+1;S.dashboardLoading=false;S.dashboardError='';S.relationsLoaded=false;S.followBackBusy=new Set();S.dashboardTab='reach';S.cases=[];S.staffList=[];S.tickets=[];S.ticket=null;S.ticketMessages=[];S.ads=[];S.googleAds=null;S.adminAds=[];S.accountModeration={strikes:0,cases:[]};S.adminHistory=false;S.googleAdNode=null;S.moderationCheckedAt=0;}
function suspended(){return Date.parse(S.accountModeration?.suspended_until||'')>Date.now();}
function pendingPost(id){return S.accountModeration?.cases?.some(c=>c.id===id&&c.status==='hidden');}
async function modRpc(name,args={}){const owner=uid();const r=await db.rpc(name,args);if(owner!==uid())throw Error('Account changed');if(r.error)throw r.error;return r.data;}
async function refreshModeration(){
 const owner=uid();if(!owner)return;const m=await modRpc('vibra_my_moderation');if(uid()!==owner)return;S.accountModeration=m||{strikes:0,cases:[]};
 const hidden=new Set(m?.cases?.filter(c=>['hidden','removed'].includes(c.status)).map(c=>c.id)||[]);
 S.feed=S.feed.filter(p=>!hidden.has(p.id));S.explore=S.explore.filter(p=>!hidden.has(p.id));S.reels=S.reels.filter(p=>!hidden.has(p.id));
 for(const c of m?.cases||[])if(c.status==='removed')S.posts.delete(c.id);
 render();
}
async function recheckVisible(){
 if(!uid()||Date.now()-(S.moderationCheckedAt||0)<20000)return;
 const owner=uid(),ids=[...new Set([...S.feed,...S.explore,...S.reels].map(p=>p.id))].slice(0,200);
 S.moderationCheckedAt=Date.now();if(!ids.length)return;
 const visible=new Set(await modRpc('vibra_visible_post_ids',{p_ids:ids})||[]);if(uid()!==owner)return;
 const gone=new Set(ids.filter(id=>!visible.has(id)));if(!gone.size)return;
 S.feed=S.feed.filter(p=>!gone.has(p.id));S.explore=S.explore.filter(p=>!gone.has(p.id));S.reels=S.reels.filter(p=>!gone.has(p.id));for(const id of gone)if(!pendingPost(id))S.posts.delete(id);invalidateDiscovery();render();
}
async function loadPublicAds(){const data=await modRpc('vibra_ads_list');S.ads=data?.ads||[];S.googleAds=data?.google||null;render();}
function sponsorCards(){return (S.ads||[]).slice(0,2).map(ad=>`<aside class="vibra-sponsor"><div class="vibra-tag">SPONSORED</div><strong>${h(ad.title)}</strong><p>${h(ad.body||'')}</p><a class="outline-btn" href="${a(safeLink(ad.url))}" target="_blank" rel="noopener noreferrer sponsored">Visit sponsor ${I('external-link',15)}</a></aside>`).join('');}
function googleAdContainer(){return !IS_NATIVE_ANDROID&&S.googleAds?.enabled&&/^ca-pub-\d{16}$/.test(S.googleAds.publisher)&&/^\d{1,20}$/.test(S.googleAds.slot)?'<div id="vibra-adsense-slot" class="vibra-google-ad"></div>':'';}
function mountGoogleAd(){
 const host=document.getElementById('vibra-adsense-slot'),g=S.googleAds;if(!host||!g?.enabled||IS_NATIVE_ANDROID)return;
 if(S.googleAdNode){if(!host.contains(S.googleAdNode))host.appendChild(S.googleAdNode);return;}
 // Do not repeatedly create ad requests during React frame updates.
 if(S.googleAdRequested)return;S.googleAdRequested=true;
 const box=document.createElement('div');box.className='vibra-google-ad-card';const label=document.createElement('small');label.textContent='Advertisement';box.append(label);
 const ins=document.createElement('ins');ins.className='adsbygoogle';ins.style.display='block';ins.dataset.adClient=g.publisher;ins.dataset.adSlot=g.slot;ins.dataset.adFormat='auto';ins.dataset.fullWidthResponsive='true';box.append(ins);S.googleAdNode=box;host.append(box);
 let script=document.querySelector('script[data-vibra-adsense]');
 const request=()=>{try{(window.adsbygoogle=window.adsbygoogle||[]).push({});}catch(e){console.warn('AdSense unavailable');}};
 if(!script){script=document.createElement('script');script.async=true;script.crossOrigin='anonymous';script.dataset.vibraAdsense='1';script.src='https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client='+encodeURIComponent(g.publisher);script.addEventListener('load',request,{once:true});document.head.appendChild(script);}else request();
}
function moderationNotice(){const m=S.accountModeration||{};return `<div class="mod-account"><strong>Account status</strong><p>${suspended()?`Suspended until ${h(new Date(m.suspended_until).toLocaleDateString())}. Posting and interactions are disabled.`:`${Number(m.strikes)||0} / 7 video strikes`}</p><button class="outline-btn" data-action="support-open">Contact support</button></div>`;}
function reportMarkup(m,close){return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog small-dialog mod-panel"><div class="dialog-head"><h2>Report ${m.targetType==='profile'?'account':'content'}</h2>${close}</div><p class="muted">Your report is confidential. Please report only genuine violations.</p><form class="mod-form" data-form="mod-report"><input type="hidden" name="target" value="${a(m.targetId)}"><input type="hidden" name="type" value="${a(m.targetType)}"><label>Reason<select name="reason" required>${[['spam','Spam'],['harassment','Harassment or bullying'],['hate','Hate speech'],['sexual','Sexual content'],['violence','Violence'],['copyright','Copyright'],['scam','Scam or fraud'],['other','Other']].map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}</select></label><label>Further details (optional)<textarea name="details" maxlength="1000" rows="3"></textarea></label><button class="primary-btn" type="submit">Submit report</button></form></div></div>`;}
function studioItems(){return [['reach','Reach manager','target','Manage additional audience'],['reports','Reports','flag','Review reported content'],['history','Review history','history','Completed decisions'],['support','Customer support','message-circle','Manage support tickets'],['ads','Advertisements','megaphone','Sponsored placements and AdSense'],...(S.staffOwner?[['team','Employees','users','Manage access to Studio']]:[])];}
function studioIsOpen(){return !IS_NATIVE_ANDROID&&S.reachAdmin&&['reach-admin','mod-dashboard'].includes(S.modal?.type);}
function studioMetrics(){const t=S.dashboardTab,n=S.adminAccounts||[];let stats=[];
 if(t==='reach'&&S.adminQuery&&n.length)stats=[['Matching accounts',n.length],['Extra target · matched',n.reduce((sum,p)=>sum+(Number(p.target_accounts)||0),0)],['Extra reached · matched',n.reduce((sum,p)=>sum+(Number(p.reached_accounts)||0),0)]];
 if(t==='reports')stats=[['Cases loaded',S.cases.length],['Awaiting review',S.cases.filter(c=>c.status==='open').length],['Hidden from public',S.cases.filter(c=>c.status==='hidden').length]];
 if(t==='history')stats=[['Decisions loaded',S.cases.length],['Approved / dismissed',S.cases.filter(c=>['restored','dismissed'].includes(c.status)).length],['Removed / suspended',S.cases.filter(c=>c.status==='removed').length]];
 if(t==='support'&&!S.ticket)stats=[['Tickets loaded',S.tickets.length],['Open',S.tickets.filter(x=>x.status==='open').length],['Closed',S.tickets.filter(x=>x.status==='closed').length]];
 if(t==='ads')stats=[['Sponsored ads',S.adminAds.length],['Active sponsored ads',S.adminAds.filter(x=>x.enabled).length],['Google AdSense',S.adminGoogle?.enabled?'Enabled':'Off']];
 if(t==='team'&&S.staffOwner)stats=[['Employees',S.staffList.length],['Matching accounts',n.length],['Your role','Owner']];
 return stats.length?`<div class="studio-metrics">${stats.map(([label,value])=>`<article class="studio-stat"><span>${h(label)}</span><strong>${typeof value==='number'?new Intl.NumberFormat().format(value):h(value)}</strong></article>`).join('')}</div>`:'';
}
function studioEmpty(title,description,ic='search'){return `<div class="studio-empty"><span class="studio-empty-icon">${I(ic,27)}</span><h3>${h(title)}</h3><p>${h(description)}</p></div>`;}
function reachDashboard(){return `<section class="studio-reach-search"><div><span class="studio-kicker">ACCOUNT LOOKUP</span><h3>Find an account</h3><p>Only accounts matching your search are listed. Set additional reach without changing organic reach.</p></div><form data-form="reach-admin-search" class="studio-search-form"><div class="studio-search-input">${I('search',21)}<input name="query" value="${a(S.adminQuery)}" placeholder="Search @username, name or account ID" maxlength="80" aria-label="Search accounts" autocomplete="off"></div><button type="submit" class="primary-btn">Search</button>${S.adminQuery?'<button type="button" class="outline-btn" data-action="studio-clear-reach">Clear</button>':''}</form></section>
${studioMetrics()}<section class="studio-section"><header class="studio-section-heading"><div><h3>${S.adminQuery?'Search results':'Account results'}</h3><p>Additional unique-account reach targets and actual progress.</p></div>${S.adminQuery?`<span class="studio-count">${S.adminAccounts.length} matches</span>`:''}</header><div class="studio-reach-grid">${S.adminAccounts.length?S.adminAccounts.map(p=>{const target=Number(p.target_accounts)||0,reached=Number(p.reached_accounts)||0,progress=target?Math.min(100,Math.round(100*reached/target)):0;return `<form class="reach-admin-account studio-reach-card" data-form="reach-admin-save"><input type="hidden" name="account" value="${a(p.id)}"><div class="studio-account-title"><span class="studio-account-avatar">${h((p.display_name||p.username||'?').slice(0,1).toUpperCase())}</span><div><strong>${h(p.display_name||p.username)}</strong><small>@${h(p.username)} · ${p.is_private?'Private':'Public'}</small></div><span class="studio-status ${target>0?'active':''}">${target&&reached>=target?'Complete':target>0?'Active':'Organic'}</span></div><div class="studio-reach-numbers"><div><span>Extra reach target</span><strong>${new Intl.NumberFormat().format(target)}</strong></div><div><span>Extra accounts reached</span><strong>${new Intl.NumberFormat().format(reached)}</strong></div></div><div class="reach-progress"><span>Campaign progress</span><strong>${progress}%</strong></div><div class="reach-meter"><span style="width:${progress}%"></span></div><div class="reach-admin-controls"><label>Set extra reach target<input type="number" name="target" value="${target}" min="0" max="${p.is_private?0:1000000}" step="1" required></label><button class="primary-btn" type="submit">Save target</button></div><small class="studio-hint">${p.is_private?'Private accounts cannot receive additional public distribution.':'Set zero to disable extra reach. Organic reach stays unchanged.'}</small></form>`}).join(''):studioEmpty(S.adminQuery?'No matching accounts':'Search to get started',S.adminQuery?'Try a different username, name or user ID.':'Enter a username or account ID to manage reach for that account.','search')}</div></section>`;}
function studioShell(){const items=studioItems(),tab=items.find(x=>x[0]===S.dashboardTab)||items[0];return `<section class="studio-shell" role="dialog" aria-modal="true" aria-labelledby="studio-title" data-studio-tab="${a(tab[0])}"><aside class="studio-sidebar"><div class="studio-brand"><span class="studio-logo">v.</span><div><strong>Vibra Studio</strong><small>ADMIN WORKSPACE</small></div></div><div class="studio-nav-label">WORKSPACE</div><nav class="studio-nav" aria-label="Studio navigation">${items.map(([key,label,ic,desc])=>`<button type="button" class="studio-nav-item ${tab[0]===key?'selected':''}" data-action="mod-tab" data-tab="${key}" ${tab[0]===key?'aria-current="page"':''}>${I(ic,20)}<span>${label}</span>${tab[0]===key?'<i></i>':''}</button>`).join('')}</nav><div class="studio-sidebar-bottom"><div class="studio-user"><span class="studio-account-avatar">${h((S.me?.username||'V').slice(0,1).toUpperCase())}</span><div><strong>@${h(S.me?.username||'member')}</strong><small>${S.staffOwner?'Owner':'Employee'}</small></div></div><button type="button" class="studio-return" data-action="close-modal">${I('arrow-left',19)} Back to Vibra</button></div></aside><div class="studio-main"><header class="studio-topbar"><div class="studio-breadcrumb"><span>Studio</span>${I('chevron-right',16)}<strong>${h(tab[1])}</strong></div><div class="studio-top-actions"><span class="studio-role">${I('shield-check',16)} ${S.staffOwner?'Owner':'Employee'}</span><button type="button" class="studio-icon-button" data-action="studio-refresh" aria-label="Refresh this section" title="Refresh this section">${I('refresh-cw',19)}</button><button type="button" class="studio-icon-button studio-close" data-action="close-modal" aria-label="Exit Studio" title="Exit Studio">${I('x',22)}</button></div></header><main class="studio-content"><div class="studio-page-head"><div><p class="studio-kicker">VIBRA MANAGEMENT</p><h1 id="studio-title" tabindex="-1">${h(tab[1])}</h1><p>${h(tab[3])}</p></div><span class="studio-private-badge">${I('lock',15)} Staff only</span></div>${S.dashboardLoading?`<div class="studio-loading"><div class="spinner"></div><p>Loading ${h(tab[1].toLowerCase())}…</p></div>`:S.dashboardError?`<div class="studio-empty"><h3>Unable to load this section</h3><p>${h(S.dashboardError)}</p><button class="primary-btn" data-action="studio-refresh">Try again</button></div>`:tab[0]==='reach'?reachDashboard():`${studioMetrics()}<div class="studio-tab-content studio-tab-${a(tab[0])}">${dashboardContents()}</div>`}</main></div></section>`;}
function caseCard(c){return `<article class="mod-card"><div class="mod-card-head"><div><strong>${c.target_type==='profile'?'Account report':c.video?'Reported video':'Reported post'} · @${h(c.username)}</strong><small>${h(c.status.toUpperCase())} · ${Number(c.reports)} total · ${Number(c.reports_today)} in 24h</small></div><span class="mod-pill">${c.status==='hidden'?'Hidden for review':h(c.status)}</span></div>${c.caption?`<p>${h(c.caption)}</p>`:''}${c.media?.length?`<div class="mod-media">${c.media.map(m=>m.type==='video'?`<video class="review-video" data-private-path="${a(m.path)}" controls playsinline preload="metadata"></video>`:dataImg(m.path,'Reported image','review-image')).join('')}</div>`:''}<details><summary>Report reasons (${c.reasons?.length||0})</summary>${(c.reasons||[]).map(r=>`<p><strong>${h(r.reason)}</strong> ${h(r.details||'')} <small>${h(new Date(r.created_at).toLocaleString())}</small></p>`).join('')}</details>${['open','hidden'].includes(c.status)?`<form class="mod-form" data-form="mod-review"><input type="hidden" name="case" value="${a(c.id)}"><label>Decision<select name="decision"><option value="restore">${c.target_type==='post'?'Approve / keep public':'Dismiss report'}</option><option value="${c.target_type==='post'?'remove':'suspend'}">${c.target_type==='post'?'Reject and permanently remove':'Suspend account for 3 months'}</option></select></label><label>Reason<textarea name="reason" required minlength="3" maxlength="500" rows="2"></textarea></label><button type="submit" class="primary-btn">Confirm decision</button></form>`:`<p>Decision: ${h(c.decision_reason||'')}</p>`}</article>`;}
function supportContent(staff){if(S.ticket){return `<button class="outline-btn" data-action="support-back" data-staff="${staff?'1':'0'}">← All tickets</button><article class="mod-card"><h3>${h(S.ticket.subject)}</h3><small>${h(S.ticket.status)} · @${h(S.ticket.username||S.me?.username||'')}</small><div class="support-messages">${S.ticketMessages.map(m=>`<div class="support-message ${m.from_staff?'staff':''}"><small>${m.from_staff?'Vibra Support':'Customer'} · ${h(new Date(m.created_at).toLocaleString())}</small><p>${h(m.body)}</p></div>`).join('')}</div>${S.ticket.status==='open'?`<form class="mod-form" data-form="support-reply"><input type="hidden" name="ticket" value="${a(S.ticket.id)}"><input type="hidden" name="staff" value="${staff?'1':'0'}"><label>Reply<textarea name="body" maxlength="2000" rows="3" required></textarea></label>${staff?'<label><input type="checkbox" name="close"> Close ticket after replying</label>':''}<button type="submit" class="primary-btn">Send reply</button></form>`:'<p>Ticket closed.</p>'}</article>`;}return `${!staff?`<form class="mod-form mod-card" data-form="support-create"><h3>Open a support ticket</h3><label>Subject<input required name="subject" maxlength="100" minlength="3"></label><label>Describe your issue<textarea required name="body" maxlength="2000" minlength="3" rows="3"></textarea></label><button type="submit" class="primary-btn">Create ticket</button></form>`:''}<div class="mod-list">${(S.tickets||[]).length?S.tickets.map(t=>`<button class="mod-ticket" data-action="support-ticket" data-id="${a(t.id)}" data-staff="${staff?'1':'0'}"><span><strong>${h(t.subject)}</strong><small>@${h(t.username||'')} · ${h(new Date(t.updated_at).toLocaleString())}</small></span><span class="mod-pill">${h(t.status)}</span></button>`).join(''):'<p class="muted">No support tickets.</p>'}</div>`;}
function adForm(ad={}){return `<form class="mod-card mod-form" data-form="ad-save"><input type="hidden" name="id" value="${a(ad.id||'')}"><label>Title<input name="title" required maxlength="100" value="${a(ad.title||'')}"></label><label>Description<textarea name="body" maxlength="300" rows="2">${h(ad.body||'')}</textarea></label><label>Destination HTTPS URL<input type="url" name="url" required placeholder="https://example.com" value="${a(ad.url||'')}"></label><label><input type="checkbox" name="enabled" ${ad.enabled!==false?'checked':''}> Active</label><button class="primary-btn" type="submit">${ad.id?'Save changes':'Create sponsored ad'}</button></form>`;}
function dashboardContents(){
 const t=S.dashboardTab;
 if(t==='reports'||t==='history')return `<section class="studio-section"><header class="studio-section-heading"><div><h3>${t==='reports'?'Review queue':'Completed reviews'}</h3><p>${t==='reports'?'Inspect reported content and choose a moderation decision.':'Review past decisions and reasons.'}</p></div></header><div class="mod-list">${S.cases.length?S.cases.map(caseCard).join(''):studioEmpty('No cases to display','Reported content and completed reviews will appear here.','flag')}</div></section>`;
 if(t==='support')return supportContent(true);
 if(t==='team'&&S.staffOwner)return `<form class="mod-form mod-card" data-form="staff-search"><label>Find verified account<input name="query" placeholder="@username, name or ID" minlength="2" maxlength="80" required></label><button class="outline-btn" type="submit">Search</button></form>${S.adminAccounts.map(p=>`<div class="mod-ticket"><span><strong>@${h(p.username)}</strong><small>${h(p.display_name||'')} · ${h(p.id)}</small></span><button class="primary-btn" data-action="staff-set" data-id="${a(p.id)}" data-add="1">Add employee</button></div>`).join('')}<h3>Current employees</h3>${S.staffList.map(p=>`<div class="mod-ticket"><span><strong>@${h(p.username)}</strong><small>${h(p.id)}</small></span><button class="outline-btn" data-action="staff-set" data-id="${a(p.id)}" data-add="0">Remove</button></div>`).join('')||'<p class="muted">No employees added yet.</p>'}`;
 if(t==='ads'){const g=S.adminGoogle||{};return `<div class="mod-card"><h3>Google AdSense (web)</h3><p class="muted">Use your approved publisher and display ad slot. Site verification, policy compliance and consent requirements must be completed before enabling.</p><form class="mod-form" data-form="ad-google"><label>Publisher ID<input name="publisher" placeholder="ca-pub-1234567890123456" value="${a(g.publisher||'')}"></label><label>Ad slot<input name="slot" placeholder="1234567890" value="${a(g.slot||'')}"></label><label><input type="checkbox" name="enabled" ${g.enabled?'checked':''}> Enable approved ads</label><button type="submit" class="primary-btn">Save AdSense settings</button></form></div><h3>Clickable sponsored ads</h3>${adForm()}${S.adminAds.map(ad=>adForm(ad)).join('')}`;}
 return '';
}
async function purgeRemovedMedia(){if(IS_NATIVE_ANDROID||!S.reachAdmin)return;const paths=await modRpc('vibra_purge_queue')||[];if(!paths.length)return;const {error}=await db.storage.from('media').remove(paths);if(!error)await modRpc('vibra_purge_done',{p_paths:paths});else console.warn('Media cleanup queued',error.message);}
async function openDashboard(tab='reach'){
 if(IS_NATIVE_ANDROID||!S.reachAdmin)throw Error('Website staff access required');
 if(!studioItems().some(x=>x[0]===tab))throw Error('Invalid Studio section');
 if(tab==='reach'){await openReachAdmin();return;}
 const owner=uid(),request=++S.dashboardRequest;S.dashboardTab=tab;S.ticket=null;S.ticketMessages=[];S.dashboardLoading=true;S.dashboardError='';
 showModal('mod-dashboard');
 const current=()=>uid()===owner&&S.dashboardRequest===request&&studioIsOpen()&&S.dashboardTab===tab;
 try{
  if(tab==='reports'||tab==='history'){const rows=await modRpc('vibra_cases',{p_status:tab==='history'?'history':'active'});if(!current())return;S.cases=rows||[];void purgeRemovedMedia().catch(()=>{});}
  if(tab==='support'){const rows=await modRpc('vibra_support_list',{p_staff:true});if(!current())return;S.tickets=rows||[];}
  if(tab==='team'){const rows=await modRpc('vibra_staff_list');if(!current())return;S.adminAccounts=[];S.staffList=rows||[];}
  if(tab==='ads'){const data=await modRpc('vibra_ads_list',{p_staff:true});if(!current())return;S.adminAds=data?.ads||[];S.adminGoogle=data?.google||{};}
 }catch(error){if(current())S.dashboardError=friendlyAuthError(error);}finally{if(current()){S.dashboardLoading=false;refreshModal();}}
}

async function openSupport(staff=false){if(staff){await openDashboard('support');return;}S.ticket=null;S.ticketMessages=[];S.tickets=await modRpc('vibra_support_list',{p_staff:false})||[];showModal('support');}
async function openSupportTicket(id,staff){if(staff&&(IS_NATIVE_ANDROID||!S.reachAdmin))throw Error('Access denied');const ticket=S.tickets.find(t=>t.id===id);if(!ticket)return;const token=S.dashboardRequest,owner=uid();const rows=await modRpc('vibra_support_thread',{p_ticket:id});if(uid()!==owner||staff&&(!studioIsOpen()||S.dashboardTab!=='support'||S.dashboardRequest!==token)||!staff&&S.modal?.type!=='support')return;S.ticket=ticket;S.ticketMessages=rows||[];showModal(staff?'mod-dashboard':'support');}
async function modSubmit(kind,values){
 if(kind==='mod-report'){const r=await modRpc('vibra_report',{p_type:String(values.get('type')),p_target:String(values.get('target')),p_reason:String(values.get('reason')),p_details:String(values.get('details')||'')});closeModal();toast(r.status==='submitted'?'Report submitted':r.status==='already_reported'?'Already reported':'This content has already been reviewed or is under review');await recheckVisible();return true;}
 if(kind==='support-create'){const id=await modRpc('vibra_support_open',{p_subject:String(values.get('subject')),p_body:String(values.get('body'))});await openSupport();await openSupportTicket(id,false);return true;}
 if(kind==='support-reply'){const staff=values.get('staff')==='1',id=String(values.get('ticket'));if(staff&&(IS_NATIVE_ANDROID||!S.reachAdmin))throw Error('Access denied');await modRpc('vibra_support_reply',{p_ticket:id,p_body:String(values.get('body')),p_staff:staff,p_close:values.has('close')});await openSupport(staff);await openSupportTicket(id,staff);return true;}
 if(!['mod-review','staff-search','ad-save','ad-google'].includes(kind))return false;
 if(IS_NATIVE_ANDROID||!S.reachAdmin)throw Error('Website staff access required');
 if(kind==='mod-review'){const decision=String(values.get('decision'));if(decision!=='restore'&&!window.confirm('Confirm this moderation action? This may permanently remove content or suspend an account.'))return true;await modRpc('vibra_review_case',{p_case:String(values.get('case')),p_decision:decision,p_reason:String(values.get('reason'))});await purgeRemovedMedia().catch(()=>{});toast('Review saved');await openDashboard('reports');}
 if(kind==='staff-search'){if(!S.staffOwner)throw Error('Owner only');S.adminAccounts=await modRpc('vibra_admin_accounts',{p_query:String(values.get('query'))})||[];refreshModal();}
 if(kind==='ad-save'){await modRpc('vibra_ads_save',{p_id:values.get('id')||null,p_title:String(values.get('title')),p_body:String(values.get('body')||''),p_url:String(values.get('url')),p_enabled:values.has('enabled')});toast('Sponsored ad saved');await openDashboard('ads');void loadPublicAds().catch(()=>{});}
 if(kind==='ad-google'){await modRpc('vibra_ads_google',{p_publisher:String(values.get('publisher')||''),p_slot:String(values.get('slot')||''),p_enabled:values.has('enabled')});toast('Google AdSense settings saved');await openDashboard('ads');void loadPublicAds().catch(()=>{});}
 return true;
}
setInterval(()=>{if(uid()&&!document.hidden)void recheckVisible().catch(()=>{});},25000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&uid()){void recheckVisible().catch(()=>{});void refreshModeration().catch(()=>{});}});
function modalMarkup() {
  if(!S.modal) return '';
  const m=S.modal;
  const close=`<button class="modal-close" data-action="close-modal" aria-label="Close">${I('x',22)}</button>`;
  if(m.type==='dm-info'||m.type==='dm-delete'){
    const msg=S.messages.find(x=>x.id===m.messageId);
    if(!msg)return '';
    if(m.type==='dm-info')return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog small-dialog dm-info-dialog" role="dialog" aria-modal="true"><div class="dialog-head"><h2>Message info</h2>${close}</div><div class="dm-info-preview">${h(msg.body|| (msg.shared_post_id?'Shared post or reel':'Media attachment'))}</div><div class="dm-info-rows"><div><span>Sent</span><strong>${h(dmDateTime(msg.created_at))}</strong></div><div><span>Delivered</span><strong>${h(msg.delivered_at?dmDateTime(msg.delivered_at):msg.read_at?'By '+dmDateTime(msg.read_at):'Not yet')}</strong></div><div><span>Seen</span><strong>${h(dmDateTime(msg.read_at))}</strong></div></div></div></div>`;
    return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog small-dialog dm-info-dialog" role="dialog" aria-modal="true"><div class="dialog-head"><h2>Delete message?</h2>${close}</div><div class="dm-delete-options"><button class="outline-btn" data-action="dm-delete-me" data-id="${a(msg.id)}">Delete for me</button>${msg.sender_id===uid()?`<button class="primary-btn dm-delete-everyone" data-action="dm-delete-everyone" data-id="${a(msg.id)}" ${canDeleteEveryone(msg)?'':'disabled'}>Delete for everyone</button><p>${canDeleteEveryone(msg)?'Available until 24 hours after the recipient sees this message.':'The 24-hour window after Seen has ended.'}</p>`:''}<button class="text-link" data-action="close-modal">Cancel</button></div></div></div>`;
  }
  if(m.type==='report')return reportMarkup(m,close);
  if(m.type==='support')return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog mod-panel support-panel"><div class="dialog-head"><h2>Customer support</h2>${close}</div>${supportContent(false)}</div></div>`;
  if(m.type==='account-status')return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog small-dialog mod-panel"><div class="dialog-head"><h2>Account status</h2>${close}</div>${moderationNotice()}${(S.accountModeration?.cases||[]).map(c=>`<div class="mod-card"><strong>${c.video?'Video':'Content'} · ${h(c.status)}</strong><p>${h(c.reason||'Awaiting review')}</p></div>`).join('')}</div></div>`;
  if(studioIsOpen())return studioShell();
  const installSettingsLink=IS_NATIVE_ANDROID ? '' : `<button class="settings-link" data-action="install-app">${I('download',21)} Install Vibra on phone ${I('chevron-right',17)}</button>`;
  if(m.type==='create') return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog create-dialog" role="dialog" aria-modal="true"><div class="dialog-head"><div><span class="eyebrow">CREATE SOMETHING NEW</span><h2>Share a moment<span class="brand-dot">.</span></h2></div>${close}</div>
    <div class="create-types">${[['post','grid-3x3','Post'],['story','circle-play','Story'],['reel','clapperboard','Reel']].map(([key,ic,l])=>`<button data-action="upload-type" data-type="${key}" class="${S.uploadType===key?'selected':''}">${I(ic,18)} ${l}</button>`).join('')}</div>
    <form data-form="create"><label class="upload-drop" for="upload-file"><input type="file" id="upload-file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" ${S.uploadType==='post'?'multiple':''} hidden />${S.previewFiles.length?`<div class="upload-previews">${S.previewFiles.map(x=>x.file.type.startsWith('video/')?`<video src="${a(x.url)}" muted controls playsinline></video>`:`<img src="${a(x.url)}" alt="Upload preview">`).join('')}</div>`:`${I('images',42)}<h3>Drop your ${S.uploadType==='story'?'story':S.uploadType==='reel'?'reel':'photos and videos'} here</h3><p>Tap to browse • JPG, PNG, WEBP, GIF, MP4, WEBM</p>`}</label>
    <div class="create-fields"><label>Caption <span class="muted">(optional)</span><textarea name="caption" placeholder="What's the story behind this moment? ✨" maxlength="${S.uploadType==='post'?2200:250}" rows="3">${a(m.caption||'')}</textarea></label>${S.uploadType==='post'?`<label>Location <span class="muted">(optional)</span><div class="input-icon">${I('map-pin',18)}<input name="location" placeholder="Where was this?" maxlength="140" value="${a(m.location||'')}"></div></label>`:''}</div>
    <div class="create-foot"><span>${I('shield-check',16)} Your content, your space</span><button type="submit" class="primary-btn" ${S.busy?'disabled':''}>${S.busy?'Publishing...':I('send',18)+' Publish '+S.uploadType}</button></div></form></div></div>`;
  if(m.type==='edit') return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog edit-dialog" role="dialog" aria-modal="true"><div class="dialog-head"><div><span class="eyebrow">MAKE IT YOURS</span><h2>Edit profile</h2></div>${close}</div><form data-form="edit-profile"><div class="edit-avatar-row">${avatar(S.me,'xl')}<div><strong>Profile photo</strong><label class="link-label">Choose a new image<input type="file" id="avatar-file" accept="image/jpeg,image/png,image/webp,image/gif" hidden /></label><small id="avatar-filename"></small></div></div>
    <label>Display name<input name="display_name" required maxlength="80" value="${a(S.me?.display_name)}" /></label><label>Username<input name="username" pattern="[a-z0-9_]{3,24}" required maxlength="24" value="${a(S.me?.username)}" /></label><label>Bio<textarea name="bio" maxlength="250" rows="3">${h(S.me?.bio||'')}</textarea></label><label>Website<input name="website" maxlength="300" value="${a(S.me?.website||'')}" placeholder="https://example.com" /></label>
    <button class="primary-btn btn-full" type="submit" ${S.busy?'disabled':''}>${S.busy?'Saving...':'Save changes'}</button></form></div></div>`;
  if(m.type==='settings') return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog settings-dialog" role="dialog" aria-modal="true"><div class="dialog-head"><div><span class="eyebrow">YOUR ACCOUNT</span><h2>Settings</h2></div>${close}</div>
    <div class="settings-row"><div>${I('lock-keyhole',22)}<span><strong>Private account</strong><small>Only approved followers can see your posts</small></span></div><button class="switch ${S.me?.is_private?'checked':''}" data-action="toggle-private" role="switch" aria-checked="${!!S.me?.is_private}"><span></span></button></div>
    <div class="privacy-section"><h3>Privacy and interactions</h3><label class="privacy-control"><span><strong>Who can comment</strong><small>Applies to new comments on your posts</small></span><select data-setting="comment_privacy"><option value="everyone" ${S.me?.comment_privacy==='everyone'?'selected':''}>Everyone</option><option value="followers" ${S.me?.comment_privacy==='followers'?'selected':''}>Followers</option><option value="off" ${S.me?.comment_privacy==='off'?'selected':''}>Off</option></select></label><label class="privacy-control"><span><strong>Who can message me</strong><small>New contacts go to Message requests</small></span><select data-setting="message_privacy"><option value="everyone" ${S.me?.message_privacy==='everyone'?'selected':''}>Everyone</option><option value="followers" ${S.me?.message_privacy==='followers'?'selected':''}>Followers</option><option value="none" ${S.me?.message_privacy==='none'?'selected':''}>Nobody</option></select></label><label class="privacy-control"><span><strong>Who sees my stories</strong><small>Followers means approved followers only</small></span><select data-setting="story_audience"><option value="everyone" ${S.me?.story_audience==='everyone'?'selected':''}>Everyone allowed by account privacy</option><option value="followers" ${S.me?.story_audience==='followers'?'selected':''}>Followers only</option></select></label></div>
    ${isAndroidApp?`<form data-form="push-preferences" class="vibra-push-settings"><h3>Android notifications</h3><p class="muted small">Notification permission is requested when you first open Vibra. Choose the alerts you want here.</p>${[['enabled','Push notifications'],['messages','Direct messages'],['likes','Likes'],['comments','Comments'],['follows','Follows and requests'],['mentions','Mentions'],['stories','Story likes'],['suggestions','People you may know']].map(([key,label])=>`<label class="vibra-push-option"><span>${h(label)}</span><input type="checkbox" name="${key}" ${S.pushPreferences[key]?'checked':''} /></label>`).join('')}<div class="vibra-push-actions"><button type="submit" class="primary-btn btn-small">Save preferences</button>${firebaseAvailable?'':'<span class="muted small">Push alerts are unavailable in this build.</span>'}</div></form>`:''}
    <div class="settings-row"><div>${I('sun-moon',22)}<span><strong>Light appearance</strong><small>Switch between light and dark</small></span></div><button class="switch ${S.light?'checked':''}" data-action="toggle-theme" role="switch" aria-checked="${!!S.light}"><span></span></button></div>
    ${installSettingsLink}<button class="settings-link" data-action="support-open">${I('message-circle',21)} Help & customer support ${I('chevron-right',17)}</button><button class="settings-link" data-action="account-status">${I('shield-check',21)} Account status ${I('chevron-right',17)}</button>${!IS_NATIVE_ANDROID&&S.reachAdmin?`<button class="settings-link" data-action="open-reach-admin">${I('shield-check',21)} Admin · Vibra Studio ${I('chevron-right',17)}</button>`:''}<button class="settings-link" data-action="edit-profile">${I('user-round-pen',21)} Edit profile ${I('chevron-right',17)}</button><button class="settings-link" data-action="change-password">${I('key-round',21)} Change password ${I('chevron-right',17)}</button><button class="settings-link" data-action="blocked-list">${I('shield-ban',21)} Blocked accounts (${S.blocked.size}) ${I('chevron-right',17)}</button><button class="settings-link" data-action="switch-account">${I('users',21)} Switch / add account ${I('chevron-right',17)}</button><button class="settings-link danger" data-action="logout">${I('log-out',21)} Log out ${I('chevron-right',17)}</button><p class="settings-tip">Your posts, messages and follows are stored securely in your Supabase project, not only on this device.</p></div></div>`;
  if(m.type==='password') return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog small-dialog" role="dialog" aria-modal="true"><div class="dialog-head"><h2>Update password</h2>${close}</div><form data-form="new-password"><label>New password<input name="password" type="password" minlength="8" required autocomplete="new-password" placeholder="At least 8 characters" /></label><button type="submit" class="primary-btn btn-full">Update password</button></form></div></div>`;
  if(m.type==='blocked') return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog small-dialog" role="dialog" aria-modal="true"><div class="dialog-head"><h2>Blocked accounts</h2>${close}</div><div class="result-list">${[...S.blocked].map(id=>{const p=getProfile(id);return `<div class="result-user">${avatar(p)}<span><strong>${h(p?.username||'Member')}</strong></span><button class="outline-btn" data-action="unblock" data-id="${id}">Unblock</button></div>`}).join('')||'<p class="muted">You have not blocked anyone.</p>'}</div></div></div>`;
  if(m.type==='comments') {
    const p=S.posts.get(m.postId);if(!p) return '';
    const person=getProfile(p.user_id),first=p.media?.[0];
    const reelSheet=S.view==='reels'&&p.is_reel;return `<div class="modal-backdrop ${reelSheet?'reel-comment-backdrop':''}" data-action="close-modal"><div class="dialog comments-dialog ${reelSheet?'reel-comment-sheet':''}" role="dialog" aria-modal="true" aria-label="Comments">${reelSheet?'<div class="reel-sheet-handle"></div>':''}<div class="detail-media">${first?(first.media_type==='video'?dataVid(first.storage_path,'detail-photo'):dataImg(first.storage_path,'Post image','detail-photo')):''}</div>
      <div class="detail-side"><div class="dialog-head detail-user">${reelSheet?`<div class="reel-sheet-title"><strong>Comments</strong><small>${num(p.commentCount||0)} comments</small></div>`:'' }<button class="post-author" data-action="profile" data-id="${p.user_id}">${avatar(person,'sm')}<span><strong>${h(person?.username)} ${badge(person)}</strong><small>${niceTime(p.created_at)} ago</small></span></button>${close}</div>
        <div class="detail-comments"><div class="detail-caption">${avatar(person,'sm')}<p><strong>${h(person?.username)} ${badge(person)}</strong> ${captionHtml(p.caption)}</p></div>${m.loading?'<div class="muted empty-comments">Loading comments…</div>':m.comments?.length?m.comments.map(c=>{
          const p2=getProfile(c.user_id);return `<div class="comment-entry ${c.parent_id?'is-reply':''}">${avatar(p2,'sm')}<div><p><strong>${h(p2?.username||'member')} ${badge(p2)}</strong> ${mentionHtml(c.body)}</p><small>${niceTime(c.created_at)}${canCommentOn(p.user_id)?` · <button data-action="reply" data-id="${c.id}" data-username="${a(p2?.username||'member')}">Reply</button>`:''}${c.user_id===uid()||p.user_id===uid()?` · <button data-action="delete-comment" data-id="${c.id}">Delete</button>`:''}</small></div></div>`;
        }).join(''):'<div class="muted empty-comments">No comments yet. Start the conversation.</div>'}</div>
        <div class="detail-actionbar"><button class="icon-btn ${p.liked?'is-liked':''}" data-action="like" data-id="${p.id}">${I('heart',23)}</button><button class="icon-btn" data-action="share" data-id="${p.id}">${I('send',22)}</button><button class="icon-btn ${S.saved.has(p.id)?'is-saved':''}" data-action="save" data-id="${p.id}">${I('bookmark',23)}</button><span>${num(p.likeCount||0)} likes</span>${p.user_id!==uid()?`<button class="icon-btn" aria-label="Report content" data-action="mod-report-post" data-id="${a(p.id)}">${I('flag',21)}</button>`:''} </div>
        ${canCommentOn(p.user_id)?`<form class="detail-reply" data-form="comment" data-post-id="${p.id}"><div class="mention-root"><input name="body" data-mention-input="1" required maxlength="1000" placeholder="${m.replyTo?'Reply to @'+m.replyTo.username:'Add a comment... @friend'}" autocomplete="off" /><div class="mention-choices" hidden></div></div><input type="hidden" name="parent_id" value="${a(m.replyTo?.id||'')}" /><button type="submit">Post</button></form>`:'<div class="comment-closed">This account limits who can comment.</div>'}</div></div></div>`;
  }
  if(m.type==='story') {
    const st=S.storyItems[S.storyPointer]; if(!st) return '';
    const p=getProfile(st.user_id)||{};
    return `<div class="story-backdrop" data-action="close-modal"><div class="story-dialog" role="dialog" aria-modal="true"><div class="story-bars">${S.storyItems.map((_,i)=>`<span class="${i<=S.storyPointer?'done':''}"></span>`).join('')}</div><div class="story-top"><button data-action="profile" data-id="${p.id}">${avatar(p,'sm')}<b>${h(p.username)}</b><small>${niceTime(st.created_at)}</small></button>${close}</div>${st.media_type==='video'?dataVid(st.storage_path,'story-full'):dataImg(st.storage_path,'Story','story-full')}<div class="story-overlay-caption">${h(st.caption||'')}</div><button class="story-left" data-action="story-prev" aria-label="Previous story"></button><button class="story-right" data-action="story-next" aria-label="Next story"></button><div class="story-controls">${st.user_id===uid()?`<div class="story-owner-actions"><button type="button" data-action="story-toggle-insights">${I('eye',18)} ${num(S.storyStats.get(st.id)?.views?.length||0)} views · ${num(S.storyStats.get(st.id)?.likes?.length||0)} likes</button><button type="button" data-action="edit-story" data-id="${st.id}">${I('pencil',18)} Edit</button><button type="button" class="danger" data-action="delete-story" data-id="${st.id}">${I('trash-2',18)} Delete</button></div>`:`<button type="button" class="story-like-btn ${S.storyStats.get(st.id)?.liked?'is-liked':''}" data-action="story-like" data-id="${st.id}">${I('heart',22)} ${S.storyStats.get(st.id)?.liked?'Liked':'Like story'}</button>`}</div>${S.storyInsightsOpen&&st.user_id===uid()?`<div class="story-insights-panel"><h3>Story insights</h3><p><b>${num(S.storyStats.get(st.id)?.views?.length||0)}</b> unique views · <b>${num(S.storyStats.get(st.id)?.likes?.length||0)}</b> likes</p><h4>Viewed by</h4>${peopleInsightMarkup((S.storyStats.get(st.id)?.views||[]).map(getProfile).filter(Boolean),'No one has viewed your story yet.')}<h4>Liked by</h4>${peopleInsightMarkup((S.storyStats.get(st.id)?.likes||[]).map(getProfile).filter(Boolean),'No likes yet.')}</div>`:''}</div></div>`;
  }
  if(m.type==='post-insights') {
    const p=S.posts.get(m.postId);
    return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog insights-dialog" role="dialog" aria-modal="true"><div class="dialog-head"><div><span class="eyebrow">POST INSIGHTS</span><h2>Engagement</h2></div>${close}</div><div class="insight-cards"><div><strong>${num(m.viewsCount||0)}</strong><span>${I('eye',16)} Unique viewers</span></div><div><strong>${num(m.likesCount||0)}</strong><span>${I('heart',16)} Likes</span></div><div><strong>${num(p?.commentCount||0)}</strong><span>${I('message-circle',16)} Comments</span></div></div><h3>People who viewed</h3>${peopleInsightMarkup(m.viewers||[],'No viewers yet.')}<h3>People who liked</h3>${peopleInsightMarkup(m.likers||[],'No likes yet.')}<p class="muted small insight-note">Unique views count signed-in accounts whose posts appeared on screen. Only you can see the viewer list.</p></div></div>`;
  }
  if(m.type==='edit-post') {
    const post=S.posts.get(m.postId);if(!post)return '';
    return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog small-dialog" role="dialog" aria-modal="true"><div class="dialog-head"><h2>Edit post</h2>${close}</div><form data-form="edit-post"><input type="hidden" name="postId" value="${a(post.id)}"/><label>Caption<textarea name="caption" maxlength="2200" rows="5">${h(post.caption||'')}</textarea></label><label>Location<input name="location" maxlength="140" value="${a(post.location||'')}"/></label><button type="submit" class="primary-btn btn-full">Save changes</button></form></div></div>`;
  }
  if(m.type==='edit-story') {
    const st=S.stories.find(x=>x.id===m.storyId);
    if(!st)return '';
    return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog small-dialog" role="dialog" aria-modal="true"><div class="dialog-head"><h2>Edit your story</h2>${close}</div><form data-form="edit-story"><input type="hidden" name="storyId" value="${a(st.id)}"/><label>Caption<textarea name="caption" maxlength="250" rows="4">${h(st.caption||'')}</textarea></label><label>Replace photo or video (optional)<input type="file" id="story-replacement" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"/></label><p class="muted small">The story still expires 24 hours after its original upload. Replacing media keeps existing views and likes.</p><button type="submit" class="primary-btn btn-full">Save story</button></form></div></div>`;
  }
  if(m.type==='post-options') {
    const post=S.posts.get(m.postId);return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog options-dialog" role="dialog" aria-modal="true"><div class="dialog-head"><h2>Post options</h2>${close}</div><button class="settings-link" data-action="share" data-id="${post.id}">${I('link',21)} Share post</button>${post.user_id===uid()?`<button class="settings-link" data-action="post-insights" data-id="${post.id}">${I('eye',21)} View insights</button><button class="settings-link" data-action="edit-post" data-id="${post.id}">${I('pencil',21)} Edit caption & location</button><button class="settings-link danger" data-action="delete-post" data-id="${post.id}">${I('trash-2',21)} Delete post</button>`:`<button class="settings-link danger" data-action="mod-report-post" data-id="${a(post.id)}">${I('flag',21)} Report content</button>`}</div></div>`;
  }
  if(m.type==='profile-options') return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog options-dialog" role="dialog" aria-modal="true"><div class="dialog-head"><h2>Account options</h2>${close}</div><button class="settings-link danger" data-action="mod-report-profile" data-id="${a(m.userId)}">${I('flag',21)} Report account</button><button class="settings-link danger" data-action="block" data-id="${m.userId}">${I('shield-ban',21)} Block this account</button></div></div>`;
  if(m.type==='share-post'){
    const item=S.posts.get(m.postId),people=(m.filtered||[...S.people.values()]).filter(p=>p.id!==uid()&&!S.blocked.has(p.id)).slice(0,35);
    return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog small-dialog share-dialog" role="dialog" aria-modal="true"><div class="dialog-head"><div><span class="eyebrow">SEND IN VIBRA</span><h2>Share ${item?.is_reel?'reel':'post'} with friends</h2></div>${close}</div><div class="large-search tiny-search">${I('search',20)}<input id="share-search" placeholder="Search username..." autocomplete="off" /></div><div class="share-people" id="share-targets">${shareTargetMarkup(people,m.postId)}</div><div class="share-footer"><button class="outline-btn" data-action="copy-share-link" data-id="${a(m.postId)}">${I('link',17)} Copy link</button><p class="muted small">Private reels can only be sent to accounts allowed to view them.</p></div></div></div>`;
  }
  if(m.type==='new-chat') return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog small-dialog" role="dialog" aria-modal="true"><div class="dialog-head"><div><span class="eyebrow">START A CONVERSATION</span><h2>New message</h2></div>${close}</div><div class="large-search tiny-search">${I('search',20)}<input id="dm-search" placeholder="Search a username" /></div><div id="dm-results" class="result-list">${[...S.people.values()].filter(p=>p.id!==uid()).slice(0,20).map(p=>`<button data-action="dm-user" data-id="${p.id}" class="result-user">${avatar(p)}<span><strong>${h(p.username)}</strong><small>${h(name(p))}</small></span>${I('send',17)}</button>`).join('')}</div></div></div>`;
  if(m.type==='follow-list') return `<div class="modal-backdrop" data-action="close-modal"><div class="dialog small-dialog" role="dialog" aria-modal="true"><div class="dialog-head"><h2>${h(m.label)}</h2>${close}</div><div class="result-list">${m.people?.length?m.people.map(p=>`<button class="result-user" data-action="profile" data-id="${p.id}">${avatar(p)}<span><strong>${h(p.username)}</strong><small>${h(name(p))}</small></span>${I('chevron-right',19)}</button>`).join(''):'<p class="muted">No accounts to show.</p>'}</div></div></div>`;
  return '';
}

let reelSheetObserver=null,reelSheetObserved=null,studioInert=new Map(),studioFocusReturn=null,studioBackClosing=false;
function applyReelSheetGeometry(){
 const sheet=document.querySelector('.reel-comment-sheet');
 if(!sheet){reelSheetObserver?.disconnect();reelSheetObserver=null;reelSheetObserved=null;return;}
 const id=S.modal?.postId||S.reelActiveId;
 const cards=[...document.querySelectorAll('.reel-item')];
 const card=cards.find(x=>x.dataset.reelId===id)||cards.find(x=>x.dataset.reelId===S.reelActiveId);
 const container=card?.querySelector('.reel-video');
 if(!container)return;
 const rect=container.getBoundingClientRect(),vv=window.visualViewport,vw=window.innerWidth,vh=window.innerHeight;
 const bounds=getReelSheetRect(rect,vw,vh,vv?vv.offsetTop+vv.height:vh,vv?.offsetTop||0);
 if(!bounds)return;
 sheet.style.setProperty('--vibra-reel-sheet-left',bounds.left+'px');
 sheet.style.setProperty('--vibra-reel-sheet-width',bounds.width+'px');
 sheet.style.setProperty('--vibra-reel-sheet-bottom',bounds.bottom+'px');
 sheet.style.setProperty('--vibra-reel-sheet-available',bounds.available+'px');
 if(reelSheetObserved!==container&&'ResizeObserver' in window){
  reelSheetObserver?.disconnect();reelSheetObserved=container;reelSheetObserver=new ResizeObserver(applyReelSheetGeometry);reelSheetObserver.observe(container);
 }
}
function syncOverlayLayout(){
 const root=document.getElementById('modal-root'),studio=root?.querySelector('.studio-shell'),sheet=root?.querySelector('.reel-comment-sheet');
 const wasStudio=document.body.classList.contains('vibra-studio-active');
 document.body.classList.toggle('vibra-studio-active',!!studio);
 document.querySelector('.reel-scroll')?.classList.toggle('reel-sheet-open',!!sheet);
 if(studio&&root){
  if(!wasStudio)studioFocusReturn=document.activeElement;
  for(const el of root.parentElement.children)if(el!==root){if(!studioInert.has(el))studioInert.set(el,el.inert);el.inert=true;}
  if(!wasStudio||!studio.contains(document.activeElement))studio.querySelector('#studio-title')?.focus({preventScroll:true});
 }else{
  for(const [el,prior] of studioInert)el.inert=prior;studioInert.clear();
  if(wasStudio&&studioFocusReturn?.isConnected)studioFocusReturn.focus({preventScroll:true});
  studioFocusReturn=null;
 }
 applyReelSheetGeometry();
}
window.addEventListener('resize',applyReelSheetGeometry,{passive:true});
window.visualViewport?.addEventListener('resize',applyReelSheetGeometry,{passive:true});
window.visualViewport?.addEventListener('scroll',applyReelSheetGeometry,{passive:true});
function studioKeyboard(e){
 if(!studioIsOpen())return false;
 if(e.key==='Tab'){
  const shell=document.querySelector('.studio-shell'),nodes=[...(shell?.querySelectorAll('button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),a[href],summary,[tabindex="0"]')||[])].filter(el=>el.getClientRects().length);
  const first=nodes[0],last=nodes.at(-1);if(first&&last&&(e.shiftKey&&document.activeElement===first||!e.shiftKey&&document.activeElement===last)){e.preventDefault();(e.shiftKey?last:first).focus();}
  return true;
 }
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();document.querySelector('.studio-search-form input')?.focus();return true;}
 return false;
}

function showModal(type,rest={}){
 const enteringStudio=['reach-admin','mod-dashboard'].includes(type)&&!studioIsOpen()&&!IS_NATIVE_ANDROID&&S.reachAdmin;
 if(enteringStudio&& !history.state?.vibraStudio){try{history.pushState({...history.state,vibraStudio:true},'',location.href);}catch{}}
 if(S.view==='reels')captureReelPlayback();S.modal={type,...rest};if(S.view==='reels')document.querySelectorAll('.reel-vid').forEach(v=>v.pause());refreshModal();
}
function refreshModal(){
 if(!S.user)return;
 const root=document.getElementById('modal-root');if(!root)return;
 const old=root.querySelector('.reel-comment-sheet .detail-comments'),y=old?.scrollTop||0,input=root.querySelector('.reel-comment-sheet input[name=body]'),draft=input?.value||'';
 const oldStudio=root.querySelector('.studio-shell'),oldTab=oldStudio?.dataset.studioTab,scrollTop=oldStudio?.querySelector('.studio-content')?.scrollTop||0;
 root.innerHTML=modalMarkup();
 const next=root.querySelector('.reel-comment-sheet .detail-comments');if(next)next.scrollTop=y;const newInput=root.querySelector('.reel-comment-sheet input[name=body]');if(newInput&&draft)newInput.value=draft;
 const nextStudio=root.querySelector('.studio-shell');if(nextStudio&&nextStudio.dataset.studioTab===oldTab&&!S.dashboardLoading){const content=nextStudio.querySelector('.studio-content');if(content)content.scrollTop=scrollTop;}
 syncOverlayLayout();icons();void hydrateMedia(root);
}
function closeModal({fromHistory=false}={}){
 const wasStudio=studioIsOpen();if(wasStudio){S.dashboardRequest++;S.dashboardLoading=false;S.dashboardError='';}
 if(S.previewFiles.length)S.previewFiles.forEach(x=>URL.revokeObjectURL(x.url));S.previewFiles=[];S.busy=false;S.modal=null;refreshModal();
 if(wasStudio&&!fromHistory&&history.state?.vibraStudio){try{studioBackClosing=true;history.back();}catch{studioBackClosing=false;}}
 if(S.view==='reels'){const active=[...document.querySelectorAll('.reel-item')].find(x=>x.dataset.reelId===S.reelActiveId);const v=active?.querySelector('video.reel-vid');if(v)void tryPlayReel(v);}
}

// ────────── Supabase queries ──────────
function check(res){ if(res.error) throw res.error; return res.data||[]; }
async function ensureProfiles(ids) {
  const owner=uid();if(!owner)return;
  const missing=[...new Set((ids||[]).filter(Boolean))].filter(id=>!S.people.has(id)||Date.now()-(S.profileFresh.get(id)||0)>120000);
  if(!missing.length) return;
  for(let i=0;i<missing.length;i+=80) {
    const people=check(await db.from('profiles').select('*').in('id',missing.slice(i,i+80)));
    if(uid()!==owner)return;
    people.forEach(p=>{S.people.set(p.id,{...S.people.get(p.id),...p});S.profileFresh.set(p.id,Date.now());});
  }
}
async function fetchMe() {
  const owner=uid(), user=S.user;if(!owner)return;
  // OAuth users and old accounts can exist in auth.users without a profile row.
  // First allow an existing auth trigger to finish, then try RLS-scoped self-creation.
  let profile=null;
  for(let attempt=0;attempt<3;attempt++){
    const res=await db.from('profiles').select('*').eq('id',owner).maybeSingle();
    if(uid()!==owner)return;
    if(res.error)throw res.error;
    profile=res.data;
    if(profile)break;
    if(attempt<2)await new Promise(resolve=>setTimeout(resolve,200*(attempt+1)));
  }
  if(!profile){
    if(uid()!==owner)return;
    const candidates=profileUsernameCandidates(user);
    const display_name=String(S.user?.user_metadata?.display_name||S.user?.user_metadata?.full_name||S.user?.email?.split('@')[0]||'Vibra member').trim().slice(0,80);
    let problem=null;
    for(const username of candidates){
      const res=await db.from('profiles').insert({id:owner,username,display_name}).select('*').single();
      if(uid()!==owner)return;
      if(!res.error){profile=res.data;break;}
      if(res.error.code==='23505'){
        const already=await db.from('profiles').select('*').eq('id',owner).maybeSingle();
        if(uid()!==owner)return;
        if(already.error)throw already.error;
        if(already.data){profile=already.data;break;}
        continue;
      }
      problem=res.error;break;
    }
    if(!profile)throw Error('Login succeeded, but your profile is missing. '+(problem?friendlyAuthError(problem):'Could not create a unique username.')+' See PROFILE-REPAIR.sql in the project.');
  }
  if(uid()!==owner)return;
  S.me=profile;S.bootError=null;
  S.people.set(profile.id,{...S.people.get(profile.id),...profile});S.profileFresh.set(profile.id,Date.now());
}

async function fetchRelations() {
  const owner=uid();if(!owner)return;
  const [f,b]=await Promise.all([
    db.from('follows').select('following_id,status').eq('follower_id',uid()),
    db.from('blocks').select('blocked_id').eq('blocker_id',uid())
  ]);
  if(uid()!==owner)return;
  S.following=new Map(check(f).map(x=>[x.following_id,x.status]));
  S.blocked=new Set(check(b).map(x=>x.blocked_id));S.relationsLoaded=true;
}
async function hydratePosts(rows){
 const owner=uid();if(!owner||!rows.length)return [];
 const ids=rows.map(x=>x.id);
 const [med,stat]=await Promise.all([
  db.from('post_media').select('*').in('post_id',ids).order('position'),
  db.rpc('vibra_post_card_stats',{p_ids:ids}),
  ensureProfiles(rows.map(x=>x.user_id))
 ]);
 if(uid()!==owner)return [];
 const media=check(med),stats=new Map();
 if(!stat.error){for(const x of stat.data||[])stats.set(x.post_id,x);}
 else{
  const [li,co,sa]=await Promise.all([db.from('likes').select('post_id,user_id').in('post_id',ids),db.from('comments').select('post_id').in('post_id',ids),db.from('saved_posts').select('post_id').eq('user_id',owner).in('post_id',ids)]);
  const likes=check(li),comments=check(co),saved=check(sa);
  for(const id of ids)stats.set(id,{like_count:likes.filter(l=>l.post_id===id).length,comment_count:comments.filter(c=>c.post_id===id).length,liked:likes.some(l=>l.post_id===id&&l.user_id===owner),saved:saved.some(x=>x.post_id===id)});
 }
 if(uid()!==owner)return [];
 const byPost=new Map();for(const m of media){if(!byPost.has(m.post_id))byPost.set(m.post_id,[]);byPost.get(m.post_id).push(m);}
 const out=rows.map(row=>{
  const prior=S.posts.get(row.id),stat=stats.get(row.id)||{};
  if(stat.saved)S.saved.add(row.id);else S.saved.delete(row.id);
  const p={...row,media:byPost.get(row.id)||[],slide:prior?.slide||0,liked:Boolean(stat.liked),likeCount:Number(stat.like_count)||0,commentCount:Number(stat.comment_count)||0};
  S.posts.set(p.id,p);return p;
 });
 void loadReelViewCounts(rows.filter(x=>x.is_reel).map(x=>x.id)).catch(()=>{});
 return out;
}
async function checkReachAdmin(){
 const owner=uid();S.reachAdmin=false;
 if(IS_NATIVE_ANDROID||!owner)return;
 const {data,error}=await db.rpc('vibra_staff_role');
 if(!error&&uid()===owner){S.reachAdmin=data?.staff===true;S.staffOwner=data?.owner===true;render();}
}
async function openReachAdmin(query=''){
 if(IS_NATIVE_ANDROID||!S.reachAdmin)throw Error('Admin access is available on the website only');
 const term=String(query).trim().slice(0,80),owner=uid(),request=++S.dashboardRequest;
 S.dashboardTab='reach';S.adminQuery=term;S.adminAccounts=[];S.dashboardError='';S.dashboardLoading=term.length>=2;showModal('reach-admin');
 if(term.length<2){if(term)toast('Enter at least two characters to search');return;}
 const current=()=>uid()===owner&&studioIsOpen()&&S.dashboardRequest===request&&S.dashboardTab==='reach';
 try{const data=await modRpc('vibra_admin_accounts',{p_query:term});if(current())S.adminAccounts=data||[];}
 catch(error){if(current())S.dashboardError=friendlyAuthError(error);}
 finally{if(current()){S.dashboardLoading=false;refreshModal();}}
}

async function setAdminReach(account,target){
 if(IS_NATIVE_ANDROID||!S.reachAdmin)throw Error('Admin access is available on the website only');
 if(!Number.isInteger(target)||target<0||target>1000000)throw Error('Enter a reach target between 0 and 1,000,000');
 const {error}=await db.rpc('vibra_admin_set_reach',{p_account:account,p_target:target});
 if(error)throw error;toast(target?'Extra reach target saved':'Extra reach disabled');await openReachAdmin(S.adminQuery);
}
async function recordReachImpression(id){
 const owner=uid(),post=S.posts.get(id);
 if(!owner||!post||post.user_id===owner||!post.reach_priority||S.reachRecorded.has(post.user_id))return;
 S.reachRecorded.add(post.user_id);
 try{const {data,error}=await db.rpc('vibra_record_reach_impression',{p_post:id});if(error)throw error;if(data!==true)S.reachRecorded.delete(post.user_id);}catch(e){if(uid()===owner)S.reachRecorded.delete(post.user_id);}
}
async function rankedPosts(surface,offset,limit,tag=''){
 const {data,error}=await db.rpc('vibra_ranked_posts_v2',{p_surface:surface,p_offset:offset,p_limit:limit,p_tag:tag,p_extras:true});
 if(!error)return data||[];
 // An unavailable recommendation service should never prevent regular browsing.
 let query=db.from('posts').select('*').order('created_at',{ascending:false}).range(offset,offset+limit-1);
 if(surface==='reels')query=query.eq('is_reel',true);
 if(tag)query=query.ilike('caption',`%#${tag}%`);
 return check(await query);
}

async function fetchFeed() {
  const owner=uid(), token=S.screenToken;
  const rows=await rankedPosts('feed',0,18);
  if(uid()!==owner)return;
  const hydratedFirst=await hydratePosts(rows);
  if(uid()!==owner||S.screenToken!==token)return;
  S.feed=hydratedFirst;S.cachedFeed=false;S.viewFresh.set('home',Date.now());saveFastCache();
  // Load later posts only after first screen has been painted. Never block login.
  setTimeout(async()=>{
    if(uid()!==owner||S.view!=='home'||S.screenToken!==token)return;
    try {
      const later=await rankedPosts('feed',18,27);
      if(!later.length||uid()!==owner||S.screenToken!==token)return;
      const hydrated=await hydratePosts(later);
      if(uid()!==owner||S.screenToken!==token)return;
      const ids=new Set(S.feed.map(p=>p.id));
      S.feed.push(...hydrated.filter(p=>!ids.has(p.id)));saveFastCache();
      if(S.view==='home')render();
    }catch(err){console.warn('Older feed posts unavailable',err);}
  },950);
}
async function fetchExplore() {
  const rows=await rankedPosts('explore',0,60);
  S.explore=await hydratePosts(rows);
}
async function fetchReelPage(offset=0){return rankedPosts('reels',offset,REEL_PAGE_SIZE,S.reelTag||'');}
async function fetchReels() {
  const targetId=S.reelStartId||(!S.reelTag?S.reelActiveId:null), owner=uid(),token=S.screenToken;
  const rows=await fetchReelPage(0);if(owner!==uid()||token!==S.screenToken)return;
  S.reelOffset=REEL_PAGE_SIZE; S.reelHasMore=rows.filter(p=>!p.reach_priority).length>=REEL_PAGE_SIZE;
  // A Home/profile Reel may be older than the first page. Always include that exact post.
  if(targetId&&!rows.some(p=>p.id===targetId)){
    const found=check(await db.from('posts').select('*').eq('id',targetId).eq('is_reel',true).limit(1));
    if(found[0])rows.unshift(found[0]);
    else if(S.reelStartId===targetId)S.reelStartId=null;
  }
  const hydrated=await hydratePosts(rows.filter(p=>!S.reelTag||reelTagList(p.caption).includes(S.reelTag)));
  if(owner!==uid()||token!==S.screenToken)return;
  S.reels=orderRecommendedReels(hydrated,targetId);S.reelCacheKey='reels:'+String(S.reelTag||'');
}
async function loadMoreReels(){
  if(S.view!=='reels'||S.loading||S.reelLoadingMore||!S.reelHasMore||!db)return;
  S.reelLoadingMore=true;
  const tag=S.reelTag, token=S.screenToken;
  try{
    const rows=await fetchReelPage(S.reelOffset);
    S.reelOffset+=REEL_PAGE_SIZE;
    if(rows.filter(p=>!p.reach_priority).length<REEL_PAGE_SIZE)S.reelHasMore=false;
    if(S.view!=='reels'||tag!==S.reelTag||token!==S.screenToken)return;
    const known=new Set(S.reels.map(r=>r.id));
    const incoming=rows.filter(p=>!known.has(p.id)&&(!tag||reelTagList(p.caption).includes(tag)));
    if(!incoming.length)return;
    const hydrated=await hydratePosts(incoming);
    if(S.view!=='reels'||tag!==S.reelTag||token!==S.screenToken)return;
    const ordered=orderRecommendedReels(hydrated,S.reelActiveId);
    S.reels.push(...ordered);
    const holder=document.querySelector('.reel-scroll');
    if(holder){holder.insertAdjacentHTML('beforeend',ordered.map(reelItemMarkup).join(''));void hydrateMedia(holder);}
  }catch(e){console.warn('Could not load more suggested reels:',e);}
  finally{S.reelLoadingMore=false;}
}
async function fetchStories() {
  const owner=uid();if(!owner)return;
  const rows=check(await db.from('stories').select('*').gt('expires_at',new Date().toISOString()).order('created_at',{ascending:false}).limit(60));
  if(uid()!==owner)return;
  S.stories=rows;
  await ensureProfiles(rows.map(x=>x.user_id));
}
async function fetchSuggestions() {
  const owner=uid();if(!owner)return;
  const rows=check(await db.from('profiles').select('*').neq('id',uid()).order('created_at',{ascending:false}).limit(30));
  if(uid()!==owner)return;
  rows.forEach(p=>S.people.set(p.id,{...S.people.get(p.id),...p}));
  S.suggestions=rows.filter(p=>!S.following.has(p.id)&&!S.blocked.has(p.id)).slice(0,8);
}
async function fetchPushPreferences(){
  const owner=uid();if(!owner)return;
  const {data,error}=await db.from('push_preferences').select('enabled,messages,likes,comments,follows,mentions,stories,suggestions')
    .eq('user_id',uid()).maybeSingle();
  if(error){console.warn('Push preferences unavailable',error.message);return;}
  if(uid()===owner)S.pushPreferences={enabled:true,messages:true,likes:true,comments:true,follows:true,mentions:true,stories:true,suggestions:true,...data};
}
async function saveNativePushToken(token){
  const owner=uid();if(!isAndroidApp||!firebaseAvailable||!owner||!token||!S.pushPreferences.enabled)return;
  const {error}=await db.from('push_devices').upsert({
    user_id:owner, token, platform:'android', direct_reply:true, last_seen_at:new Date().toISOString()
  },{onConflict:'user_id,token'});
  if(uid()!==owner)return;
  if(error){S.pushRegistered=false;console.warn('FCM token registration failed',error.message);}
  else {S.pushRegistered=true;if(S.modal?.type==='settings')refreshModal();}
}
async function startPushForAccount(){
  const owner=uid();if(!isAndroidApp||!owner)return;
  await fetchPushPreferences();
  if(uid()!==owner)return;
  if(S.pushPreferences.enabled){
    try {
      // First-launch permission is handled independently of authentication.
      const state=await registerNativePush();
      if(uid()===owner&&state?.token)await saveNativePushToken(state.token);
    }catch(error){console.warn('FCM resume failed',error);}
  }
}
async function openNativeNotification(payload){
  if(!payload||!S.user){window.__VIBRA_PUSH_PENDING__=payload;return;}
  const notificationId=String(payload.notification_id||'');
  if(!/^[0-9a-f-]{36}$/i.test(notificationId))return;
  const {data:n,error}=await db.from('notifications').select('id,user_id,actor_id,kind,target_id')
    .eq('id',notificationId).eq('user_id',uid()).maybeSingle();
  if(error||!n)return;
  await db.from('notifications').update({is_read:true}).eq('id',n.id).eq('user_id',uid());
  window.__VIBRA_PUSH_PENDING__=null;
  closeModal();
  if(n.kind==='message'&&n.target_id){
    await navigate('messages');
    await openChat(n.target_id);
  } else if(['like','comment','mention'].includes(n.kind)&&n.target_id){
    await openComments(n.target_id);
  } else if(n.kind==='story_mention'||n.kind==='story_like'){
    await openStory(n.kind==='story_like'?uid():n.actor_id);
  } else if(['follow','follow_request','follow_accept','friend_joined'].includes(n.kind)&&n.actor_id){
    await showProfile(n.actor_id);
  } else await navigate('notifications');
}
window.__VIBRA_PUSH_OPEN__=openNativeNotification;
window.addEventListener('vibra:fcm-token',event=>{
  if(S.user&&S.pushPreferences.enabled&&event?.detail?.token)void saveNativePushToken(event.detail.token);
});
window.addEventListener('vibra:push-received',()=>{
  if(S.user)void fetchNotifications().then(()=>{toast('New Vibra activity');render();}).catch(()=>{});
});
window.addEventListener('vibra:push-status',event=>{
  if(event?.detail?.message)toast(event.detail.message);
});

async function acknowledgeDelivered(ids,owner=uid()){
 const unique=[...new Set((ids||[]).filter(Boolean))];if(!owner||uid()!==owner||!unique.length)return;
 const {error}=await db.from('messages').update({delivered_at:new Date().toISOString()}).in('id',unique).neq('sender_id',owner).is('delivered_at',null);
 if(error)console.warn('Message delivery acknowledgement unavailable',error.message);
}
async function fetchNotifications() {
  const owner=uid();if(!owner)return;
  const [activity,messages,activityCount,chatCount]=await Promise.all([
    db.from('notifications').select('*').eq('user_id',owner).neq('kind','message').order('created_at',{ascending:false}).limit(75),
    db.from('notifications').select('*').eq('user_id',owner).eq('kind','message').eq('is_read',false).order('created_at',{ascending:false}).limit(100),
    db.from('notifications').select('id',{count:'exact',head:true}).eq('user_id',owner).neq('kind','message').eq('is_read',false),
    db.from('notifications').select('id',{count:'exact',head:true}).eq('user_id',owner).eq('kind','message').eq('is_read',false)
  ]);
  if(uid()!==owner)return;
  const incoming=check(messages);
  void acknowledgeDelivered(incoming.map(n=>n.message_id),owner).catch(()=>{});
  const rows=[...check(activity),...incoming];
  S.notifications=rows;S.activityUnread=activityCount.count??rows.filter(n=>n.kind!=='message'&&!n.is_read).length;S.chatUnread=chatCount.count??rows.filter(n=>n.kind==='message'&&!n.is_read).length;
  await ensureProfiles(rows.map(x=>x.actor_id));
}
async function fetchConversations() {
  const id=uid();if(!id)return;
  const rows=check(await db.from('conversations').select('*').or(`created_by.eq.${id},recipient_id.eq.${id}`).order('created_at',{ascending:false}).limit(120));
  if(uid()!==id)return;
  S.chatSummaries=new Map();
  if(rows.length){
    const previews=check(await db.from('messages').select('id,conversation_id,sender_id,body,media_type,shared_post_id,created_at,read_at,delivered_at').in('conversation_id',rows.map(c=>c.id)).order('created_at',{ascending:false}).limit(500));
    if(uid()!==id)return;
    void acknowledgeDelivered(previews.filter(m=>m.sender_id!==id&&!m.delivered_at).map(m=>m.id),id).catch(()=>{});
    previews.forEach(m=>{
      const old=S.chatSummaries.get(m.conversation_id)||{unread:0,last:null};
      if(!old.last)old.last=m;
      if(m.sender_id!==uid()&&!m.read_at)old.unread++;
      S.chatSummaries.set(m.conversation_id,old);
    });
    rows.sort((a,b)=>new Date(S.chatSummaries.get(b.id)?.last?.created_at||b.created_at)-new Date(S.chatSummaries.get(a.id)?.last?.created_at||a.created_at));
  }
  if(uid()!==id)return;
  S.conversations=rows; await ensureProfiles(rows.flatMap(c=>[c.created_by,c.recipient_id]));
}
async function fetchMessages(id) {
  const owner=uid();if(!owner)return;
  const rows=check(await db.from('messages').select('*').eq('conversation_id',id).order('created_at',{ascending:false}).limit(200));
  if(uid()!==owner||S.activeChat!==id)return;
  S.messages=rows.reverse();
  if(S.selectedMessage&&!S.messages.some(m=>m.id===S.selectedMessage)){S.selectedMessage=null;if(['dm-info','dm-delete'].includes(S.modal?.type))S.modal=null;}
  const related=[...new Set(rows.map(m=>m.shared_post_id).filter(Boolean))].filter(id=>!S.posts.has(id));
  if(related.length){const posts=check(await db.from('posts').select('*').in('id',related).limit(100));await hydratePosts(posts);}
  if(uid()!==owner||S.activeChat!==id)return;
  const unread=rows.filter(m=>m.sender_id!==owner&&!m.read_at).map(m=>m.id);
  if(document.hidden||S.view!=='messages'){
    void acknowledgeDelivered(rows.filter(m=>m.sender_id!==owner&&!m.delivered_at).map(m=>m.id),owner).catch(()=>{});
    return;
  }
  if(unread.length){
    const {data:receipts,error}=await db.from('messages').update({read_at:new Date().toISOString()}).in('id',unread).neq('sender_id',owner).is('read_at',null).select('id,read_at,delivered_at');
    if(error)console.warn('Could not mark messages read:',error.message);
    else if(uid()===owner&&S.activeChat===id){const map=new Map((receipts||[]).map(m=>[m.id,m]));S.messages=S.messages.map(m=>map.has(m.id)?{...m,...map.get(m.id)}:m);}
  }
  if(uid()===owner&&S.activeChat===id){
    const {error:readError}=await db.from('notifications').update({is_read:true}).eq('user_id',owner).eq('kind','message').eq('target_id',id).eq('is_read',false);
    if(!readError)await fetchNotifications();
  }
}
async function fetchSavedPosts() {
  const rows=check(await db.from('saved_posts').select('post_id').eq('user_id',uid()).order('created_at',{ascending:false}).limit(120));
  const ids=rows.map(r=>r.post_id);S.saved=new Set(ids);
  if(!ids.length)return;
  const visible=check(await db.from('posts').select('*').in('id',ids));
  await hydratePosts(visible);
}
async function loadProfileView(id) {
  if(!id)return;
  const fresh=check(await db.from('profiles').select('*').eq('id',id).limit(1));
  if(fresh[0]){S.people.set(id,{...S.people.get(id),...fresh[0]});if(id===uid())S.me=S.people.get(id);}
  else await ensureProfiles([id]);
  const [posts,followers,following]=await Promise.all([
    db.from('posts').select('*').eq('user_id',id).order('created_at',{ascending:false}).limit(90),
    db.from('follows').select('*',{count:'exact',head:true}).eq('following_id',id).eq('status','accepted'),
    db.from('follows').select('*',{count:'exact',head:true}).eq('follower_id',id).eq('status','accepted')
  ]);
  check(posts); if(followers.error)throw followers.error; if(following.error)throw following.error;
  const keep=new Set((posts.data||[]).map(p=>p.id));for(const [k,p] of S.posts)if(p.user_id===id&&!keep.has(k))S.posts.delete(k);
  await hydratePosts(posts.data||[]);
  const p=S.people.get(id); if(p){p.followersCount=followers.count||0;p.followingCount=following.count||0;}
}
// Android Back behavior:
//  1. On Home, scrolling below the header adds ONE temporary history entry.
//  2. Back removes that entry and brings Home to the very top.
//  3. Another Back on Home has no app-owned entry left, so the browser/OS may exit.
// Other sections use one secondary entry. Moving there from a scrolled Home REPLACES
// its temporary scroll entry so returning Home never needs an extra Back press.
const HOME_BACK_SCROLL_THRESHOLD = 120;
let homeScrollHistorySettling = false;
try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (_) {}
function scrollHomeToTop(){
  S.homeScrollY = 0;
  window.scrollTo({top:0, left:0, behavior:'instant'});
}
function rememberScreenInHistory(view){
  if(!S.user)return;
  try {
    let current=history.state&&typeof history.state==='object'?history.state:{};
    if(!current.vibraScreen){
      history.replaceState({...current,vibraScreen:'home',vibraScrollGuard:false},'',location.href);
      current=history.state;
    }
    if(view==='home'){
      if(current.vibraScreen!=='home'||current.vibraScrollGuard){
        history.replaceState({...current,vibraScreen:'home',vibraScrollGuard:false},'',location.href);
      }
      return;
    }
    if(current.vibraScreen===view && !current.vibraScrollGuard)return;
    const next={...current,vibraScreen:view,vibraScrollGuard:false};
    if(current.vibraScreen==='home' && !current.vibraScrollGuard){
      history.pushState(next,'',location.href);
    }else{
      // Reuse the guard slot (or previous secondary slot), preserving one Home entry.
      history.replaceState(next,'',location.href);
    }
  }catch(e){console.warn('Navigation history unavailable:',e);}
}
function updateHomeScrollHistory(){
  if(!S.user||S.view!=='home'||S.loading||S.modal||homeScrollHistorySettling)return;
  const y=window.scrollY||document.documentElement.scrollTop||0;
  S.homeScrollY=y;
  try{
    const current=history.state;
    if(!current?.vibraScreen){
      history.replaceState({...(current||{}),vibraScreen:'home',vibraScrollGuard:false},'',location.href);
    }
    if(y>HOME_BACK_SCROLL_THRESHOLD && history.state?.vibraScreen==='home' && !history.state?.vibraScrollGuard){
      history.pushState({...history.state,vibraScreen:'home',vibraScrollGuard:true},'',location.href);
    }else if(y<=8 && history.state?.vibraScrollGuard){
      // A swipe up to the top clears the guard as well. Back from top should exit.
      homeScrollHistorySettling=true;
      history.back();
    }
  }catch(e){console.warn('Home back guard unavailable:',e);}
}
async function loadScreen(view,{fromHistory=false}={}) {
  void recheckVisible().catch(()=>{});
  if(suspended()&&!['notifications','profile'].includes(view))view='profile';
  if(!fromHistory)rememberScreenInHistory(view);
  const changing=S.view!==view;
  if(view==='home' && changing)scrollHomeToTop();
  if(S.view==='reels' && view!=='reels') {
    captureReelPlayback({persist:true});
    document.querySelectorAll('.reel-vid').forEach(video=>video.pause());
    S.reelObserver?.disconnect();
  }
  const token=++S.screenToken;
  const key=view==='reels'?'reels:'+String(S.reelTag||''):view;
  const directReel=view==='reels'&&S.reelStartId&&!S.reels.some(p=>p.id===S.reelStartId);
  const hasCache=view==='home'?S.feed.length>0:view==='explore'?S.explore.length>0:view==='reels'?S.reelCacheKey===key&&S.reels.length>0&&!directReel:view==='messages'?S.conversations.length>0:view==='notifications'?S.notifications.length>0:false;
  const fresh=changing&&!directReel&&hasCache&&['home','explore','reels'].includes(view)&&Date.now()-(S.viewFresh.get(key)||0)<25000;
  S.view=view; S.modal=null; if(changing)S.selectedMessage=null; S.loading=view!=='home'&&!hasCache;
  if(view==='home'){S.feedPending=!hasCache;S.feedError=null;}
  render();
  if(changing)window.scrollTo({top:0,left:0,behavior:'instant'});
  if(fresh)return;
  if(view==='home') {
    // Paint Home immediately; feed, stories and suggestions are independent.
    void fetchFeed().then(()=>{
      if(token===S.screenToken&&S.view==='home'){S.feedPending=false;render();}
    }).catch(err=>{
      if(token===S.screenToken&&S.view==='home'){S.feedPending=false;S.feedError=friendlyAuthError(err);render();}
      console.warn('Feed refresh failed',err);
    });
    void Promise.allSettled([fetchStories(),fetchSuggestions()]).then(()=>{
      if(token===S.screenToken&&S.view==='home')render();
    });
    return;
  }
  try {
    if(view==='explore') await fetchExplore();
    if(view==='reels') await fetchReels();
    if(view==='profile') { await loadProfileView(S.viewUser||uid()); if(!S.viewUser && S.profileTab==='saved') await fetchSavedPosts(); }
    if(view==='messages') await fetchConversations();
    if(view==='notifications') await Promise.all([fetchNotifications(),fetchRelations()]);
    if(view==='search') await doSearch(S.searchText);
  } catch(e) {onError(e);}
  if(token===S.screenToken){
    S.loading=false;if(['explore','reels'].includes(view))S.viewFresh.set(key,Date.now());render();
    if(view==='messages'&&S.activeChat)scrollChat();
    if(view==='home' && changing)requestAnimationFrame(scrollHomeToTop);
  }
}
async function showProfile(id) { closeModal();S.viewUser=id||uid();S.profileTab='posts';await loadScreen('profile'); }
async function navigate(view) {
  if(view==='create'){showModal('create');return;}
  if(view==='home'){
    if(S.view==='home'){
      if(history.state?.vibraScrollGuard){
        homeScrollHistorySettling=true;
        history.back();
      }else scrollHomeToTop();
      return;
    }
    if(history.state?.vibraScreen && history.state.vibraScreen!=='home'){
      history.back(); // One popstate returns to the ONLY Home entry.
      return;
    }
    S.viewUser=null;S.activeChat=null;
    await loadScreen('home',{fromHistory:true});
    return;
  }
  S.viewUser=null;
  S.activeChat=view==='messages'?S.activeChat:null;
  await loadScreen(view);
}
async function doSearch(q) {
  if(!db||!q?.trim()){S.searchResults=[];S.searchPosts=[];return;}
  const term=q.trim().slice(0,80);
  const txt=term.startsWith('#')?term:term.replace(/^@/,'');
  const [persons,posts]=await Promise.all([
    db.from('profiles').select('*').or(`username.ilike.%${escapeFilter(txt)}%,display_name.ilike.%${escapeFilter(txt)}%`).limit(24),
    db.from('posts').select('*').ilike('caption',`%${txt}%`).limit(24)
  ]);
  const ps=check(persons);ps.forEach(p=>S.people.set(p.id,{...S.people.get(p.id),...p}));
  S.searchResults=ps;S.searchPosts=await hydratePosts(check(posts));
}
function escapeFilter(s){return s.replace(/[^\p{L}\p{N}_ ]/gu,'').slice(0,70);}
async function openComments(postId) {
  if(!S.posts.has(postId)) {
    const {data,error}=await db.from('posts').select('*').eq('id',postId).maybeSingle();
    if(error)throw error;if(!data)throw Error('Post not found or not accessible');
    await hydratePosts([data]);
  }
  const owner=uid(),existing=S.modal?.type==='comments'&&S.modal.postId===postId;
  if(!existing)showModal('comments',{postId,comments:[],replyTo:null,loading:true});
  const modal=S.modal;
  try{const rows=check(await db.from('comments').select('*').eq('post_id',postId).order('created_at',{ascending:true}).limit(250));
  await ensureProfiles(rows.map(x=>x.user_id));
  if(uid()!==owner||S.modal!==modal)return;
  S.modal.comments=rows;S.modal.loading=false;refreshModal();
  markPostSeen(postId).catch(console.warn);
  }catch(e){if(S.modal===modal){S.modal.loading=false;refreshModal();}throw e;}
}
async function openStory(userId) {
  S.storyItems=S.stories.filter(x=>x.user_id===userId).sort((a,b)=>new Date(a.created_at)-new Date(b.created_at));
  if(!S.storyItems.length)return;
  S.storyPointer=0;S.storyInsightsOpen=false;showModal('story');await storyViewed();await loadStoryStats(S.storyItems[0].id);
}
async function storyViewed() {
  const st=S.storyItems[S.storyPointer];if(!st||st.user_id===uid())return;
  const {error}=await db.from('story_views').upsert({story_id:st.id,user_id:uid()},{onConflict:'story_id,user_id',ignoreDuplicates:true});
  if(error)console.warn(error.message);
}
async function storyMove(dir) {const next=S.storyPointer+dir;if(next<0||next>=S.storyItems.length){closeModal();return;}S.storyPointer=next;S.storyInsightsOpen=false;refreshModal();await storyViewed();await loadStoryStats(S.storyItems[next].id);}
async function loadStoryStats(storyId) {
  const st=S.stories.find(x=>x.id===storyId);if(!st)return;
  if(st.user_id===uid()){
    const [v,l]=await Promise.all([db.from('story_views').select('user_id').eq('story_id',storyId).limit(250),db.from('story_likes').select('user_id').eq('story_id',storyId).limit(250)]);
    const views=check(v).map(x=>x.user_id),likes=check(l).map(x=>x.user_id);
    S.storyStats.set(storyId,{views,likes,liked:false});await ensureProfiles([...views,...likes]);
  }else{
    const {data,error}=await db.from('story_likes').select('user_id').eq('story_id',storyId).eq('user_id',uid()).maybeSingle();
    if(error)throw error;S.storyStats.set(storyId,{views:[],likes:[],liked:!!data});
  }
  if(S.modal?.type==='story'&&S.storyItems[S.storyPointer]?.id===storyId)refreshModal();
}
async function toggleStoryLike(storyId){
  const st=S.stories.find(x=>x.id===storyId);if(!st||st.user_id===uid())return;
  const prior=S.storyStats.get(storyId)?.liked||false;
  const res=prior?await db.from('story_likes').delete().eq('story_id',storyId).eq('user_id',uid()):await db.from('story_likes').insert({story_id:storyId,user_id:uid()});
  if(res.error)throw res.error;
  S.storyStats.set(storyId,{views:[],likes:[],liked:!prior});refreshModal();
}
async function deleteStory(id){
  const st=S.stories.find(x=>x.id===id);if(!st||st.user_id!==uid())return;
  if(!confirm('Delete this story permanently?'))return;
  check(await db.from('stories').delete().eq('id',id));
  await db.storage.from('media').remove([st.storage_path]).catch(console.warn);
  S.stories=S.stories.filter(x=>x.id!==id);S.storyStats.delete(id);
  closeModal();toast('Story deleted');render();
}
async function updateStory(form){
  const id=form.get('storyId'),st=S.stories.find(x=>x.id===id);if(!st||st.user_id!==uid())throw Error('Story not found');
  const file=document.getElementById('story-replacement')?.files?.[0];let newPath=null;
  try{
    const oldPath=st.storage_path;
    if(file)newPath=await upload(file);
    const change={caption:String(form.get('caption')||'').trim()};
    if(newPath){change.storage_path=newPath;change.media_type=file.type.startsWith('video/')?'video':'image';}
    const {data,error}=await db.from('stories').update(change).eq('id',id).select('*').single();if(error)throw error;
    Object.assign(st,data);
    if(newPath){S.signed.delete(oldPath);await db.storage.from('media').remove([oldPath]);}
    // Delete old media after the database update, never before it.
    closeModal();toast('Story updated');await openStory(st.user_id);
    const idx=S.storyItems.findIndex(x=>x.id===id);if(idx>=0&&idx!==S.storyPointer){S.storyPointer=idx;refreshModal();await loadStoryStats(id);}
  }catch(e){if(newPath)await db.storage.from('media').remove([newPath]);throw e;}
}
async function updatePost(form){
  const id=form.get('postId'),post=S.posts.get(id);if(!post||post.user_id!==uid())throw Error('Post not found');
  const {data,error}=await db.from('posts').update({caption:String(form.get('caption')||'').trim(),location:String(form.get('location')||'').trim()}).eq('id',id).select('*').single();
  if(error)throw error;Object.assign(post,data);closeModal();toast('Post updated');render();
}
async function postInsights(postId){
  const p=S.posts.get(postId);if(!p||p.user_id!==uid())throw Error('Only the post owner can view insights');
  const [v,l]=await Promise.all([
    db.from('post_views').select('user_id',{count:'exact'}).eq('post_id',postId).order('viewed_at',{ascending:false}).limit(150),
    db.from('likes').select('user_id',{count:'exact'}).eq('post_id',postId).order('created_at',{ascending:false}).limit(150)
  ]);
  const views=check(v),likes=check(l);await ensureProfiles([...views,...likes].map(x=>x.user_id));
  showModal('post-insights',{postId,viewsCount:v.count||0,likesCount:l.count||0,viewers:views.map(x=>getProfile(x.user_id)).filter(Boolean),likers:likes.map(x=>getProfile(x.user_id)).filter(Boolean)});
}
async function markPostSeen(id){
  if(!document.hidden&&S.view!=='reels')void recordReachImpression(id);
  if(!uid()||S.postSeen.has(id))return;
  const p=S.posts.get(id);if(!p||p.user_id===uid())return;
  S.postSeen.add(id);
  const {error}=await db.from('post_views').upsert({post_id:id,user_id:uid()},{onConflict:'post_id,user_id',ignoreDuplicates:true});
  if(error){S.postSeen.delete(id);console.warn('Could not record post view:',error.message);}
}
function installPostObserver(){
  if(S.postObserver)S.postObserver.disconnect();
  if(!('IntersectionObserver' in window)||!uid())return;
  S.postObserver=new IntersectionObserver(entries=>{
    entries.filter(x=>x.isIntersecting&&x.intersectionRatio>=.6).forEach(x=>{
      const id=x.target.dataset.postId;
      if(!id||(S.postSeen.has(id)&&(!S.posts.get(id)?.reach_priority||S.reachRecorded.has(S.posts.get(id)?.user_id))))return;
      S.postObserver.unobserve(x.target);
      setTimeout(()=>{const el=x.target,r=el.getBoundingClientRect(),visible=Math.max(0,Math.min(innerHeight,r.bottom)-Math.max(0,r.top));if(S.user&&!document.hidden&&el.isConnected&&r.height>0&&visible/r.height>=.6&&S.posts.has(id))markPostSeen(id).catch(console.warn);},650);
    });
  },{threshold:[.6]});
  document.querySelectorAll('.post-card[data-post-id]').forEach(x=>S.postObserver.observe(x));
}
async function updatePrivacy(key,value){
  const options={comment_privacy:['everyone','followers','off'],message_privacy:['everyone','followers','none'],story_audience:['everyone','followers']};
  if(!options[key]?.includes(value))throw Error('Invalid privacy setting');
  const {data,error}=await db.from('profiles').update({[key]:value,updated_at:new Date().toISOString()}).eq('id',uid()).select('*').single();
  if(error)throw error;S.me=data;S.people.set(uid(),{...S.people.get(uid()),...data});toast('Privacy updated');refreshModal();
}
async function decideRequest(id,status){
  if(!['accepted','declined'].includes(status))throw Error('Invalid request action');
  const conv=S.conversations.find(x=>x.id===id);if(!conv||conv.recipient_id!==uid())throw Error('Request not found');
  const {error}=await db.from('conversations').update({status}).eq('id',id).eq('recipient_id',uid());
  if(error)throw error;
  if(status==='declined')S.activeChat=null;
  await fetchConversations();if(status==='accepted'&&S.activeChat===id)await fetchMessages(id);
  toast(status==='accepted'?'Message request accepted':'Message request declined');render();
}
async function installApp(){
  // Installed Android apps must not offer to download/install themselves.
  if(IS_NATIVE_ANDROID)return;
  // Website install actions download the actual Android APK.
  if (window.VibraInstall) return window.VibraInstall.open();
  alert('Please open Vibra on its HTTPS website in Chrome or Safari to install.');
}

async function viewFollowList(id,type) {
  const col=type==='followers'?'following_id':'follower_id';
  const rows=check(await db.from('follows').select('follower_id,following_id').eq(col,id).eq('status','accepted').limit(100));
  const ids=rows.map(x=>type==='followers'?x.follower_id:x.following_id);
  await ensureProfiles(ids);showModal('follow-list',{label:type==='followers'?'Followers':'Following',people:ids.map(getProfile).filter(Boolean)});
}
async function followBack(id){
 const owner=uid();if(!owner||owner===id||S.followBackBusy.has(id)||S.following.has(id))return;
 S.followBackBusy.add(id);render();
 try {
  const current=await db.from('follows').select('status').eq('follower_id',owner).eq('following_id',id).maybeSingle();if(current.error)throw current.error;if(uid()!==owner)return;
  if(current.data){S.following.set(id,current.data.status);return;}
  const result=await db.from('follows').insert({follower_id:owner,following_id:id}).select('status').single();
  if(uid()!==owner)return;
  if(result.error){if(result.error.code==='23505'){await fetchRelations();return;}throw result.error;}
  S.following.set(id,result.data.status);S.suggestions=S.suggestions.filter(p=>p.id!==id);toast(result.data.status==='pending'?'Follow request sent':'Following!');
 }finally{if(uid()===owner){S.followBackBusy.delete(id);render();}}
}
async function followUser(id) {
  if(!id||id===uid())return;
  const current=S.following.get(id);
  if(current) {check(await db.from('follows').delete().eq('follower_id',uid()).eq('following_id',id));S.following.delete(id);toast(current==='pending'?'Request withdrawn':'Unfollowed');}
  else {const result=await db.from('follows').insert({follower_id:uid(),following_id:id}).select('status').single();if(result.error)throw result.error;S.following.set(id,result.data.status);toast(result.data.status==='pending'?'Follow request sent':'Following!');}
  S.suggestions=S.suggestions.filter(p=>p.id!==id);
  if(S.view==='profile'&&(S.viewUser||uid())===id) await loadProfileView(id);
  render();
}
async function acceptFollow(id) {
  check(await db.from('follows').update({status:'accepted'}).eq('follower_id',id).eq('following_id',uid()));
  toast('Follow request accepted');
  await fetchNotifications();render();
}
function updateReactionDisplay(id){
  if(S.view!=='reels')return false;
  const card=[...document.querySelectorAll('.reel-item')].find(item=>item.dataset.reelId===id);
  if(!card)return false;
  const p=S.posts.get(id), like=card.querySelector('[data-action="like"]'),save=card.querySelector('[data-action="save"]');
  like?.classList.toggle('is-liked',!!p?.liked);
  const count=like?.querySelector('span');if(count)count.textContent=num(p?.likeCount||0);
  save?.classList.toggle('is-saved',S.saved.has(id));
  return true;
}
async function toggleLike(id) {
  const p=S.posts.get(id);if(!p)return;
  const prior=p.liked;p.liked=!prior;p.likeCount=Math.max(0,(p.likeCount||0)+(prior?-1:1));
  if(p.is_reel&&!prior)learnFromReel(id,2);
  if(!updateReactionDisplay(id))render();
  const result=prior?await db.from('likes').delete().eq('post_id',id).eq('user_id',uid()):await db.from('likes').insert({post_id:id,user_id:uid()});
  if(result.error){p.liked=prior;p.likeCount=Math.max(0,(p.likeCount||0)+(prior?1:-1));if(!updateReactionDisplay(id))render();throw result.error;}
}
async function toggleSaved(id) {
  const old=S.saved.has(id);old?S.saved.delete(id):S.saved.add(id);
  if(S.posts.get(id)?.is_reel&&!old)learnFromReel(id,3);
  if(!updateReactionDisplay(id))render();
  const res=old?await db.from('saved_posts').delete().eq('post_id',id).eq('user_id',uid()):await db.from('saved_posts').insert({post_id:id,user_id:uid()});
  if(res.error){old?S.saved.add(id):S.saved.delete(id);if(!updateReactionDisplay(id))render();throw res.error;}
  toast(old?'Removed from saved':'Saved to your collection');
}
async function sendComment(postId,body,parent_id=null) {
  const clean=String(body||'').trim();
  if(!clean)throw Error('Write a comment first');
  // The parent-id validation happens in the database trigger, not a recursive RLS policy.
  const {data,error}=await db.from('comments').insert({post_id:postId,user_id:uid(),body:clean,parent_id:parent_id||null}).select('id').single();
  if(error)throw new Error(`${error.message}${error.code==='42501'?' — Check comment privacy and run supabase-upgrade-v2.sql.':''}`);
  if(!data?.id)throw Error('Comment was not saved');
  const p=S.posts.get(postId);if(p)p.commentCount=(p.commentCount||0)+1;
  if(S.modal?.type==='comments'&&S.modal.postId===postId){S.modal.replyTo=null;const input=document.querySelector('.detail-reply input[name=body]');if(input)input.value='';}
  await openComments(postId);
  toast('Comment posted');
}
async function deleteComment(id) {
  if(!confirm('Delete this comment?'))return;
  const postId=S.modal?.postId;check(await db.from('comments').delete().eq('id',id));
  const p=S.posts.get(postId);if(p)p.commentCount=Math.max(0,(p.commentCount||0)-1);
  await openComments(postId);toast('Comment deleted');
}
async function publishPost(form) {
  if(S.busy)return;
  const files=S.previewFiles.map(x=>x.file);
  if(!files.length)throw Error('Choose a photo or video first');
  if(S.uploadType==='reel'&&(!files[0].type.startsWith('video/')||files.length!==1))throw Error('Reels require one video file');
  if(S.uploadType!=='post'&&files.length!==1)throw Error('Choose a single file');
  if(files.length>10)throw Error('Maximum 10 files per post');
  S.busy=true;refreshModal();
  const stored=[];let createdPost=null;
  try {
    for(const file of files) stored.push({path:await upload(file),kind:file.type.startsWith('video/')?'video':'image'});
    if(S.uploadType==='story') {
      check(await db.from('stories').insert({user_id:uid(),storage_path:stored[0].path,media_type:stored[0].kind,caption:form.get('caption')?.trim()||''}));
      toast('Story shared for 24 hours!');
    } else {
      const result=await db.from('posts').insert({user_id:uid(),caption:form.get('caption')?.trim()||'',location:form.get('location')?.trim()||'',is_reel:S.uploadType==='reel'}).select('id').single();
      if(result.error)throw result.error;createdPost=result.data.id;
      check(await db.from('post_media').insert(stored.map((x,i)=>({post_id:createdPost,storage_path:x.path,media_type:x.kind,position:i}))));
      toast(S.uploadType==='reel'?'Reel published!':'Your moment is live!');
    }
    invalidateDiscovery();closeModal();await loadScreen('home');
  } catch(e) {
    if(createdPost)await db.from('posts').delete().eq('id',createdPost);
    if(stored.length)await db.storage.from('media').remove(stored.map(x=>x.path));
    throw e;
  } finally {S.busy=false;refreshModal();}
}
async function removePost(id) {
  if(!confirm('Permanently delete this post?'))return;
  const p=S.posts.get(id);if(!p||p.user_id!==uid())return;
  check(await db.from('posts').delete().eq('id',id));
  await db.storage.from('media').remove((p.media||[]).map(x=>x.storage_path));
  S.posts.delete(id);S.feed=S.feed.filter(p=>p.id!==id);S.explore=S.explore.filter(p=>p.id!==id);S.reels=S.reels.filter(p=>p.id!==id);invalidateDiscovery();closeModal();toast('Post deleted');await loadScreen(S.view);
}
async function saveProfile(form) {
  if(S.busy)return; S.busy=true;
  try {
    const patch={display_name:(form.get('display_name')||'').trim(),username:(form.get('username')||'').trim().toLowerCase(),
      bio:(form.get('bio')||'').trim(),website:(form.get('website')||'').trim(),updated_at:new Date().toISOString()};
    if(!/^[a-z0-9_]{3,24}$/.test(patch.username))throw Error('Username: 3–24 lowercase letters, digits, or underscores');
    if(patch.website && safeLink(patch.website)==='#')throw Error('Enter a valid website URL');
    const file=document.getElementById('avatar-file')?.files?.[0];
    if(file) patch.avatar_path=await upload(file,'avatars');
    const res=await db.from('profiles').update(patch).eq('id',uid()).select('*').single();if(res.error)throw res.error;
    S.me=res.data; S.people.set(uid(),{...S.people.get(uid()),...res.data});
    closeModal();toast('Profile updated!');S.viewUser=null;await loadScreen('profile');
  } finally {S.busy=false;}
}
async function togglePrivate() {
  const next=!S.me.is_private;
  const res=await db.from('profiles').update({is_private:next}).eq('id',uid()).select('*').single();if(res.error)throw res.error;
  S.me=res.data;S.people.set(uid(),{...S.people.get(uid()),...res.data});invalidateDiscovery();
  refreshModal();toast(next?'Account is private':'Account is public');
}
async function blockUser(id) {
  if(!confirm('Block this account? They will not be able to see your posts or contact you.'))return;
  check(await db.from('blocks').insert({blocker_id:uid(),blocked_id:id}));
  await db.from('follows').delete().eq('follower_id',uid()).eq('following_id',id);
  await db.from('follows').delete().eq('follower_id',id).eq('following_id',uid());
  S.blocked.add(id);S.following.delete(id);S.feed=S.feed.filter(p=>p.user_id!==id);S.explore=S.explore.filter(p=>p.user_id!==id);S.reels=S.reels.filter(p=>p.user_id!==id);invalidateDiscovery();closeModal();toast('Account blocked');await navigate('home');
}
async function unblockUser(id) {
  check(await db.from('blocks').delete().eq('blocker_id',uid()).eq('blocked_id',id));
  S.blocked.delete(id);invalidateDiscovery();refreshModal();toast('Account unblocked');
}
async function newChat(otherId) {
  if(!otherId||otherId===uid())return;
  const pair=[uid(),otherId].sort().join(':');
  let {data,error}=await db.from('conversations').select('*').eq('pair_key',pair).maybeSingle();
  if(error)throw error;
  if(!data){const r=await db.from('conversations').insert({created_by:uid(),recipient_id:otherId}).select('*').single();
    if(r.error){if(r.error.code!=='23505')throw r.error; const existing=await db.from('conversations').select('*').eq('pair_key',pair).single();if(existing.error)throw existing.error;data=existing.data;}else data=r.data;
  }
  if(data.status==='declined')throw Error('Your message request was declined');
  closeModal();S.inboxTab=data.recipient_id===uid()&&data.status==='pending'?'requests':'chats';S.activeChat=data.id;await loadScreen('messages');await openChat(data.id);
}
async function openChat(id) {
  const owner=uid();if(!owner)return;
  S.activeChat=id;S.selectedMessage=null;S.messages=[];render();
  await fetchMessages(id);
  if(uid()!==owner||S.activeChat!==id)return;
  if(S.chatChannel)await db.removeChannel(S.chatChannel);
  if(uid()!==owner||S.activeChat!==id)return;
  S.chatChannel=db.channel(`vibra-dm-${id}`).on('postgres_changes',{event:'*',schema:'public',table:'messages',filter:`conversation_id=eq.${id}`},async()=>{
    if(S.activeChat===id&&S.view==='messages'){try{await fetchMessages(id);await fetchConversations();render();scrollChat();}catch(e){console.warn(e);}}
  }).subscribe();
  render();scrollChat();
}
function scrollChat() {setTimeout(()=>{const e=document.getElementById('chat-scroll');if(e)e.scrollTop=e.scrollHeight;},50);}
async function sendMessage(body,file,sharedPostId=null) {
  if(!S.activeChat)throw Error('Select a conversation first');
  if(!body?.trim()&&!file&&!sharedPostId)throw Error('Write a message, attach a file, or share a reel');
  let path=null;
  try {
    if(file)path=await upload(file);
    check(await db.from('messages').insert({conversation_id:S.activeChat,sender_id:uid(),body:body.trim(),media_path:path,media_type:file?(file.type.startsWith('video/')?'video':'image'):null,shared_post_id:sharedPostId}));
    await fetchMessages(S.activeChat);await fetchConversations();render();scrollChat();
  } catch(e){if(path) await db.storage.from('media').remove([path]);throw e;}
}
async function sharePost(id){
 const post=S.posts.get(id);if(!post)throw Error('Post not found');
 if(S.people.size<5)await fetchSuggestions();
 showModal('share-post',{postId:id});
}
async function copyShareLink(id){
 const shareUrl=new URL(CANONICAL_WEB_URL);
 shareUrl.searchParams.set(S.posts.get(id)?.is_reel?'reel':'post',id);
 const url=shareUrl.href;
 try{await navigator.clipboard.writeText(url);toast('Post link copied');}
 catch{window.prompt('Copy this link:',url);}
}
async function shareToUser(postId,friendId){
 if(!S.posts.has(postId))throw Error('Reel or post is not available');
 await newChat(friendId);
 await sendMessage('',null,postId);
 toast('Shared in your chat');
}
async function deleteSelectedMessage(id,everyone){
 const m=S.messages.find(x=>x.id===id);
 if(!m)throw Error('Message unavailable');
 if(everyone&&!canDeleteEveryone(m))throw Error('Delete for everyone is available until 24 hours after Seen');
 const result=await db.rpc('vibra_delete_message',{p_message:id,p_everyone:everyone});
 if(result.error)throw result.error;
 if(everyone&&m.media_path)await db.storage.from('media').remove([m.media_path]);
 S.selectedMessage=null;closeModal();
 S.messages=S.messages.filter(x=>x.id!==id);
 await fetchMessages(S.activeChat);await fetchConversations();render();toast(everyone?'Deleted for everyone':'Deleted for you');
}
async function openSharedPost(id){
 const post=S.posts.get(id);
 if(!post)throw Error('This post is unavailable or private');
 if(post.is_reel)await openReelFromPost(id);else await openComments(id);
}
async function openUsername(username){
 const p=[...S.people.values()].find(p=>p.username?.toLowerCase()===username.toLowerCase());
 if(p){await showProfile(p.id);return;}
 const {data,error}=await db.from('profiles').select('id').eq('username',username.toLowerCase()).maybeSingle();
 if(error)throw error;if(!data)throw Error('Account not found');await showProfile(data.id);
}
async function switchAccount(){
 if(!confirm('Switch account? You will sign in to your other account.'))return;
 await signOut();S.authMode='login';renderAuth();toast('Choose an account and sign in');
}
async function readAllNotifications() {
  const {error}=await db.from('notifications').update({is_read:true}).eq('user_id',uid()).neq('kind','message').eq('is_read',false);
  if(error)throw error;S.notifications.forEach(x=>{if(x.kind!=='message')x.is_read=true});S.activityUnread=0;render();
}

// ────────── Auth and configuration ──────────
function renderSdkError() {
  setAppHtml(`<main class="loading-screen"><div class="logo-mark">v.</div><h2>Could not load the Supabase client</h2><p>Check your internet connection and reload the page.</p><p class="muted">${h(sdkLoadError?.message||'CDN unavailable')}</p><button class="primary-btn" data-action="reload-app">Try again</button></main>`);
}
function renderSetup() {
  setAppHtml(`<main class="auth-layout"><section class="auth-showcase"><div class="auth-logo"><span class="brand-emblem">v.</span> vibra.</div><div class="showcase-content"><h1>Connect Vibra<br>to Supabase.</h1><p>The React app needs your existing project's URL and its public publishable/anon key. Never enter a secret or service-role key.</p></div></section>
    <section class="auth-main"><div class="auth-card"><span class="eyebrow">ONE-TIME SETUP</span><h2>Supabase is not configured</h2><p class="auth-subtitle">Restore the working values from the old Vibra <code>config.js</code> or your Supabase Dashboard → Project Settings → API Keys.</p>
    <form data-form="connect-supabase"><label>Project URL<input name="supabase_url" type="url" placeholder="https://project-ref.supabase.co" autocomplete="url" required></label>
    <label>Publishable / legacy anon key<input name="supabase_key" type="text" autocomplete="off" spellcheck="false" placeholder="sb_publishable_..." required></label>
    <button type="submit" class="primary-btn btn-full">Connect on this device</button></form>
    <p class="auth-disclaimer">This saves only the PUBLIC key locally in this browser. For all visitors, set the same values in <code>public/config.js</code> before deploying. Google login also requires an authorized redirect to ${h(AUTH_REDIRECT)}.</p>
    </div></section></main>`);
}
function renderProfileLoading(){
  const failed=!!S.bootError;
  setAppHtml(`<main class="loading-screen"><div class="logo-mark">v.</div><h2>${failed?'Profile could not be loaded':'Setting up your account…'}</h2><p>${failed?h(S.bootError):'Restoring your Vibra account and feed.'}</p>${failed?`<div class="auth-repair-actions"><button type="button" class="primary-btn" data-action="retry-profile">Try again</button><button type="button" class="outline-btn" data-action="logout">Sign out</button></div>`:''}</main>`);
}

function renderAuth() {
  const signup=S.authMode==='signup';
  setAppHtml(`<main class="auth-layout"><section class="auth-showcase"><div class="auth-logo"><span class="brand-emblem">v.</span> vibra<span class="brand-dot">.</span></div><div class="showcase-content"><span class="showcase-tag">✦ A LITTLE MORE CONNECTED</span><h1>Life is better<br>when we <em>share it.</em></h1><p>A home for your favorite moments, the people you love, and everything in between.</p><div class="showcase-collage"><div class="collage-tall"><span>Collect moments.<br>Not things.</span></div><div class="collage-small one">${I('heart',36)}</div><div class="collage-small two">${I('sparkles',33)}</div></div></div><div class="showcase-footer">A place to be you. © ${new Date().getFullYear()} Vibra</div></section>
    <section class="auth-main"><div class="auth-card"><div class="auth-mobile-brand"><span class="brand-emblem">v.</span> vibra<span class="brand-dot">.</span></div><span class="eyebrow">WELCOME TO VIBRA</span><h2>${signup?'Create your account':'Welcome back'}</h2><p class="auth-subtitle">${signup?'Join a community made for the moments that matter.':'Your people and your favorite moments are waiting.'}</p><div class="auth-tabs"><button data-action="auth-mode" data-mode="login" class="${!signup?'selected':''}">Log in</button><button data-action="auth-mode" data-mode="signup" class="${signup?'selected':''}">Sign up</button></div>
    <form data-form="auth">${signup?`<label>Display name<input name="display_name" maxlength="80" required placeholder="Your name" autocomplete="name" /></label><label>Username<input name="username" maxlength="24" pattern="[a-zA-Z0-9_]{3,24}" required placeholder="your_username" autocomplete="username" /></label>`:''}<label>Email<input name="email" type="email" required autocomplete="email" placeholder="you@example.com" value="${a(S.loginEmail||'')}" /></label><label>Password<input name="password" type="password" minlength="8" required autocomplete="${signup?'new-password':'current-password'}" placeholder="At least 8 characters" /></label>${!signup?`<button type="button" class="forgot" data-action="forgot-password">Forgot password?</button>`:''}<button class="primary-btn btn-full auth-submit" type="submit">${signup?'Create account':'Log in'} ${I('arrow-right',18)}</button></form>
    ${!signup?'<div class="auth-verification-help"><span>Missing your verification email?</span><button type="button" data-action="resend-confirmation">Resend verification link</button></div>':''}<div class="recent-accounts">${!signup&&recentAccounts().length?`<small>RECENT ACCOUNTS</small><div>${recentAccounts().map(email=>`<button type="button" data-action="choose-account" data-email="${a(email)}">${I('circle-user-round',16)} ${h(email)}</button>`).join('')}</div>`:''}</div><div class="auth-divider"><span>or continue with</span></div><button class="google-btn" data-action="google-auth"><strong class="google-g">G</strong> Google</button>${IS_NATIVE_ANDROID ? '' : `<div class="auth-install">${installButton('outline-btn auth-install-btn')}</div>`}<p class="auth-disclaimer">By continuing, you agree to use this social space respectfully. ${signup?'Check your email to confirm your account if verification is enabled.':''}</p></div></section></main>`);
  icons();
}
let currentBoot = null, bootUserId = null;
let lastResendAt=0, resendPending=false;
async function bootstrapUser(user) {
  if(!user)return;
  if(S.user?.id===user.id && S.me)return;
  if(currentBoot && bootUserId===user.id)return currentBoot;
  bootUserId=user.id;
  currentBoot=(async()=>{
    const profileSlowTimer=setTimeout(()=>{
      if(S.user?.id===user.id&&!S.me){
        S.bootError='Supabase is responding slowly. Check your connection, or try again.';
        renderProfileLoading();
      }
    },8000);
    resetFastCache();resetModerationState();S.user=user;S.reachAdmin=false;S.adminAccounts=[];S.reachRecorded.clear();S.bootError=null;rememberAccount(user.email);S.me=null;S.people.clear();S.posts.clear();S.feed=[];S.explore=[];S.reels=[];S.stories=[];
    S.view='home';S.viewUser=null;S.storyStats.clear();S.postSeen.clear();S.activeChat=null;
    const restored=restoreFastCache(user.id);
    if(restored&&S.feed.length){try{await recheckVisible();}catch{S.feed=[];S.posts.clear();S.cachedFeed=false;}}
    S.reelPausedByUser.clear();S.reelTracking.clear();readReelState();render();
    try {
      try{await fetchMe();}catch(error){if(!restored||!S.me)throw error;console.warn('Profile refresh unavailable; using account-scoped snapshot');}
      if(uid()!==user.id||!S.me)return;
      clearTimeout(profileSlowTimer);
      void startPushForAccount();void checkReachAdmin();void refreshModeration().catch(()=>{});void loadPublicAds().catch(()=>{});
      // Optional social tables must not turn a valid Auth session into a failed login.
      // RLS still controls what a signed-in user can see on the server.
      // The profile is enough to enter Home. Optional networks run in the
      // background and must never hold a signed-in user behind a spinner.
      void Promise.allSettled([
        fetchRelations(), loadRemoteReelState(), fetchNotifications()
      ]).then(results=>{
        if(results.some(x=>x.status==='rejected'))console.warn('Optional Vibra data partially unavailable');
        if(S.user?.id===user.id && S.me)render();
      });
      try { subscribeGlobal(); } catch (err) { console.warn('Realtime unavailable, continuing without it', err); }
      await loadScreen('home');
      if(window.__VIBRA_PUSH_PENDING__) {
        const waiting=window.__VIBRA_PUSH_PENDING__;
        void openNativeNotification(waiting).catch(error=>console.warn('Pending push navigation failed',error));
      }
      const params=new URLSearchParams(location.search);
      const reel=params.get('reel'),q=params.get('post');
      if(reel&&/^[0-9a-f-]{36}$/i.test(reel)){
        const r=check(await db.from('posts').select('*').eq('id',reel).eq('is_reel',true).limit(1));
        if(r[0]){await hydratePosts(r);await openReelFromPost(reel);}
      }else if(q&&/^[0-9a-f-]{36}$/i.test(q))await openComments(q);
    } catch(e){if(uid()===user.id){S.bootError=friendlyAuthError(e);onError(e);render();}}finally{clearTimeout(profileSlowTimer);}
  })();
  const thisBoot=currentBoot;
  try{return await thisBoot;}finally{if(currentBoot===thisBoot){currentBoot=null;bootUserId=null;}}
}
function subscribeGlobal() {
  if(S.channel)db.removeChannel(S.channel);
  S.channel=db.channel(`vibra-alerts-${uid()}`)
    .on('postgres_changes',{event:'*',schema:'public',table:'notifications',filter:`user_id=eq.${uid()}`},async()=>{
      try{await fetchNotifications();await refreshModeration().catch(()=>{});if(S.user)render();}catch(e){console.warn(e);}
    })
    .on('postgres_changes',{event:'*',schema:'public',table:'follows',filter:`follower_id=eq.${uid()}`},async()=>{try{await fetchRelations();if(S.user)render();}catch(e){console.warn(e);}})
    .on('postgres_changes',{event:'*',schema:'public',table:'follows',filter:`following_id=eq.${uid()}`},async()=>{
      await fetchMe().catch(()=>{});
      if(S.view==='profile')await loadProfileView(S.viewUser||uid()).catch(()=>{});
      if(S.user)render();
    })
    .on('postgres_changes',{event:'*',schema:'public',table:'conversations',filter:`recipient_id=eq.${uid()}`},async()=>{
      if(S.view==='messages'){try{await fetchConversations();render();}catch(e){console.warn(e);}}
    })
    .on('postgres_changes',{event:'*',schema:'public',table:'conversations',filter:`created_by=eq.${uid()}`},async()=>{
      if(S.view==='messages'){try{await fetchConversations();render();}catch(e){console.warn(e);}}
    })
    .on('postgres_changes',{event:'DELETE',schema:'public',table:'messages'},async(payload)=>{
      if(S.view==='messages'&&S.activeChat&&S.messages.some(m=>m.id===payload.old?.id)){try{await fetchMessages(S.activeChat);await fetchConversations();render();}catch(e){console.warn(e);}}
      else if(S.view==='messages'){try{await fetchConversations();render();}catch(e){console.warn(e);}}
    })
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'messages'},async()=>{
      if(S.view==='messages'){try{await fetchConversations();render();}catch(e){console.warn(e);}}
    }).subscribe();
}
async function signOut() {
  if(S.user&&isAndroidApp&&getCurrentPushToken()){
    const {error}=await db.from('push_devices').delete().eq('user_id',uid())
      .eq('token',getCurrentPushToken());
    if(error)console.warn('Could not unregister push token on logout',error.message);
  }
  S.pushRegistered=false;
  resetFastCache({disk:true});S.screenToken++;
  closeModal();
  if(S.channel)await db.removeChannel(S.channel);
  if(S.chatChannel)await db.removeChannel(S.chatChannel);
  const {error}=await db.auth.signOut({scope:'local'});if(error)throw error;
  if(S.reelPersistTimer){clearTimeout(S.reelPersistTimer);S.reelPersistTimer=0;}
  S.reelActiveId=null;S.reelStartId=null;S.reelTag='';S.reelProgress.clear();S.reelInterests={};
  resetModerationState();S.user=null;S.reachAdmin=false;S.adminAccounts=[];S.reachRecorded.clear();S.me=null;S.channel=null;S.chatChannel=null;S.feed=[];S.explore=[];S.reels=[];S.stories=[];S.notifications=[];S.activityUnread=0;S.chatUnread=0;S.suggestions=[];S.people.clear();S.posts.clear();S.conversations=[];S.messages=[];S.chatSummaries.clear();S.activeChat=null;S.following.clear();S.blocked.clear();S.saved.clear();S.storyStats.clear();S.postSeen.clear();S.signed.clear();render();
}

// ────────── Input events ──────────
// A stationary two-second press selects a message; scrolling cancels the gesture.
let dmPress=null,dmSuppressUntil=0;
function cancelDmPress(){if(dmPress)clearTimeout(dmPress.timer);dmPress=null;}
document.addEventListener('pointerdown',e=>{
 const bubble=e.target.closest?.('[data-message-id]');if(!bubble||e.button!==0)return;
 cancelDmPress();const id=bubble.dataset.messageId;
 dmPress={id,x:e.clientX,y:e.clientY,pointer:e.pointerId,timer:setTimeout(()=>{
   dmPress=null;dmSuppressUntil=Date.now()+700;dmSelect(id);
   try{navigator.vibrate?.(25);}catch{}
 },2000)};
},{passive:true});
document.addEventListener('pointermove',e=>{if(dmPress&&e.pointerId===dmPress.pointer&&Math.hypot(e.clientX-dmPress.x,e.clientY-dmPress.y)>12)cancelDmPress();},{passive:true});
for(const event of ['pointerup','pointercancel','scroll'])document.addEventListener(event,cancelDmPress,{capture:true,passive:true});
document.addEventListener('contextmenu',e=>{const bubble=e.target.closest?.('[data-message-id]');if(!bubble)return;e.preventDefault();if(e.pointerType==='mouse')dmSelect(bubble.dataset.messageId);});
document.addEventListener('keydown',e=>{const bubble=e.target.closest?.('[data-message-id]');if(bubble&&e.target===bubble&&(e.key==='Enter'||e.key===' ')){e.preventDefault();dmSelect(bubble.dataset.messageId);}else if(e.key==='Escape'&&S.selectedMessage&&!S.modal)dmClearSelection();});
document.addEventListener('click',e=>{if(Date.now()<dmSuppressUntil&&e.target.closest?.('[data-message-id]')){e.preventDefault();e.stopImmediatePropagation();}},true);

document.addEventListener('click', async e=>{
  const btn=e.target.closest('[data-action]');if(!btn)return;
  const action=btn.dataset.action,id=btn.dataset.id;
  // The dimmed backdrop closes a modal, but clicks on the dialog itself must not.
  if(action==='close-modal' && (btn.classList.contains('modal-backdrop')||btn.classList.contains('story-backdrop')) && e.target!==btn)return;
  e.preventDefault();
  try {
    if(btn.dataset.notification&&S.user){
      const {error}=await db.from('notifications').update({is_read:true}).eq('user_id',uid()).eq('id',btn.dataset.notification);
      if(!error)void fetchNotifications().then(()=>render()).catch(()=>{});
    }
    switch(action) {
      case 'reload-app':location.reload();break;
      case 'retry-profile':{
        if(currentBoot){location.reload();break;}
        if(S.user){S.bootError=null;await bootstrapUser(S.user);}
        else location.reload();
        break;
      }
      case 'auth-mode': S.loginEmail=document.querySelector('.auth-card input[name=email]')?.value?.trim()||S.loginEmail;S.authMode=btn.dataset.mode;render();break;
      case 'resend-confirmation': {
        if(resendPending)return;
        if(Date.now()-lastResendAt<60000)throw Error('Please wait one minute before requesting another verification email.');
        const email=String(document.querySelector('.auth-card input[name=email]')?.value||S.loginEmail||'').trim().toLowerCase();
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Enter your registration email address first.');
        resendPending=true;btn.disabled=true;
        try {
          const {error}=await db.auth.resend({type:'signup',email,options:{emailRedirectTo:EMAIL_CONFIRM_REDIRECT}});
          if(error)throw error;
          lastResendAt=Date.now();S.loginEmail=email;
          toast('Verification email requested. Check your inbox and spam folder. Use only the newest link.');
        } finally {resendPending=false;if(btn.isConnected)btn.disabled=false;}
        break;
      }
      case 'forgot-password': {
        const email=String(document.querySelector('.auth-card input[name=email]')?.value||S.loginEmail||'').trim().toLowerCase();
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Enter a valid email address first');
        const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:EMAIL_CONFIRM_REDIRECT});if(error)throw error;
        toast('Password reset link sent, if the account exists');break;
      }
      case 'google-auth': {
        if (IS_NATIVE_ANDROID) {
          // Google blocks OAuth in embedded Android WebViews: use Chrome Custom Tab.
          const {data,error}=await db.auth.signInWithOAuth({
            provider:'google',
            options:{redirectTo:NATIVE_OAUTH_REDIRECT,skipBrowserRedirect:true}
          });
          if(error)throw error;
          if(!data?.url)throw Error('Google login could not start');
          const {Browser}=await import('@capacitor/browser');
          await Browser.open({url:data.url});
        } else {
          const {error}=await db.auth.signInWithOAuth({provider:'google',options:{redirectTo:EMAIL_CONFIRM_REDIRECT}});
          if(error)throw error;
        }
        break;
      }
      case 'nav':await navigate(btn.dataset.view||'home');break;
      case 'open-reel':await openReelFromPost(id);break;
      case 'reel-tag':await showReelsForHashtag(btn.dataset.tag||'');break;
      case 'toggle-reel':toggleReel(id);break;
      case 'profile':await showProfile(id);break;
      case 'open-create': S.uploadType=btn.dataset.type||'post';S.previewFiles=[];showModal('create');break;
      case 'upload-type': S.uploadType=btn.dataset.type;S.previewFiles.forEach(x=>URL.revokeObjectURL(x.url));S.previewFiles=[];refreshModal();break;
      case 'close-modal':closeModal();break;
      case 'edit-profile':showModal('edit');break;
      case 'open-settings':showModal('settings');break;
      case 'open-reach-admin':await openDashboard();break;
      case 'mod-tab':await openDashboard(btn.dataset.tab);break;
      case 'studio-refresh':if(S.dashboardTab==='reach')await openReachAdmin(S.adminQuery);else await openDashboard(S.dashboardTab);break;
      case 'studio-clear-reach':await openReachAdmin('');break;
      case 'mod-report-post':showModal('report',{targetType:'post',targetId:id});break;
      case 'mod-report-profile':showModal('report',{targetType:'profile',targetId:id});break;
      case 'support-open':await openSupport();break;
      case 'account-status':await refreshModeration();showModal('account-status');break;
      case 'support-back':await openSupport(btn.dataset.staff==='1');break;
      case 'support-ticket':await openSupportTicket(id,btn.dataset.staff==='1');break;
      case 'staff-set':if(IS_NATIVE_ANDROID||!S.staffOwner)throw Error('Owner access required');if(window.confirm(btn.dataset.add==='1'?'Grant this account employee permissions?':'Remove employee permissions?')){await modRpc('vibra_staff_set',{p_account:id,p_add:btn.dataset.add==='1'});await openDashboard('team');toast('Employee access updated');}break;
      case 'install-app':await installApp();break;
      case 'inbox-tab':S.selectedMessage=null;S.inboxTab=btn.dataset.tab==='requests'?'requests':'chats';S.activeChat=null;S.messages=[];render();break;
      case 'request-decision':await decideRequest(id,btn.dataset.status);break;
      case 'toggle-theme':S.light=!S.light;try{localStorage.setItem('vibra-theme',S.light?'light':'dark');}catch{}paint();break;
      case 'toggle-private':await togglePrivate();break;
      case 'blocked-list':showModal('blocked');break;
      case 'change-password':showModal('password');break;
      case 'logout':await signOut();break;
      case 'switch-account':await switchAccount();break;
      case 'choose-account':S.loginEmail=btn.dataset.email;renderAuth();document.querySelector('.auth-card input[name=password]')?.focus();break;
      case 'share-to-user':await shareToUser(btn.dataset.post,id);break;
      case 'copy-share-link':await copyShareLink(id);break;
      case 'dm-clear-selection':dmClearSelection();break;
      case 'dm-message-info':showModal('dm-info',{messageId:id});break;
      case 'dm-message-delete':showModal('dm-delete',{messageId:id});break;
      case 'dm-delete-me':await deleteSelectedMessage(id,false);break;
      case 'dm-delete-everyone':if(!btn.disabled)await deleteSelectedMessage(id,true);break;
      case 'open-shared-post':await openSharedPost(id);break;
      case 'profile-username':await openUsername(btn.dataset.username);break;
      case 'pick-mention':{const box=btn.closest('.mention-root'),input=box?.querySelector('[data-mention-input]');if(input){const before=input.value.slice(0,input.selectionStart),after=input.value.slice(input.selectionStart),m=before.match(/(^|\s)@([a-z0-9_]{0,24})$/i);if(m){const newBefore=before.slice(0,before.length-m[2].length-1)+ '@'+btn.dataset.username+' ';input.value=newBefore+after;input.focus();input.setSelectionRange(newBefore.length,newBefore.length);box.querySelector('.mention-choices').hidden=true;}}break;}
      case 'profile-options':showModal('profile-options',{userId:id});break;
      case 'block':await blockUser(id);break;
      case 'unblock':await unblockUser(id);break;
      case 'follow':await followUser(id);break;
      case 'follow-back':await followBack(id);break;
      case 'accept-follow':await acceptFollow(id);break;
      case 'follow-list':await viewFollowList(id,btn.dataset.type);break;
      case 'feed-filter':S.feedMode=btn.dataset.filter;render();break;
      case 'profile-tab':S.profileTab=btn.dataset.tab;if(S.profileTab==='saved')await loadScreen('profile');else render();break;
      case 'like':await toggleLike(id);break;
      case 'save':await toggleSaved(id);break;
      case 'comments':await openComments(id);break;
      case 'post-options':showModal('post-options',{postId:id});break;
      case 'post-insights':await postInsights(id);break;
      case 'edit-post':showModal('edit-post',{postId:id});break;
      case 'delete-post':await removePost(id);break;
      case 'share':await sharePost(id);break;
      case 'slide':{const p=S.posts.get(id);if(p){p.slide=Math.min(p.media.length-1,Math.max(0,(p.slide||0)+Number(btn.dataset.dir)));render();}break;}
      case 'reply':{if(S.modal?.type==='comments'){S.modal.replyTo={id,username:btn.dataset.username};refreshModal();const input=document.querySelector('.detail-reply input[name=body]');if(input){input.value=`@${btn.dataset.username} `;input.focus();}}break;}
      case 'delete-comment':await deleteComment(id);break;
      case 'view-story':await openStory(id);break;
      case 'story-like':await toggleStoryLike(id);break;
      case 'story-toggle-insights':S.storyInsightsOpen=!S.storyInsightsOpen;refreshModal();break;
      case 'edit-story':showModal('edit-story',{storyId:id});break;
      case 'delete-story':await deleteStory(id);break;
      case 'story-prev':await storyMove(-1);break;
      case 'story-next':await storyMove(1);break;
      case 'tag':if(S.view==='reels')await showReelsForHashtag(btn.dataset.tag||'');else{S.searchText=btn.dataset.tag;await navigate('search');}break;
      case 'read-all':await readAllNotifications();break;
      case 'new-chat':showModal('new-chat');break;
      case 'dm-user':await newChat(id);break;
      case 'open-chat':await openChat(id);break;
      case 'close-chat':S.activeChat=null;S.selectedMessage=null;render();break;
      case 'notification-post':closeModal();await openComments(id);break;
      case 'notification-story':closeModal();await openStory(btn.dataset.kind==='story_like'?uid():btn.dataset.actor);break;
      case 'notification-chat':closeModal();await navigate('messages');await openChat(id);break;
    }
  } catch(err){onError(err);}
});

document.addEventListener('submit',async e=>{
  const form=e.target.closest('[data-form]');if(!form)return;e.preventDefault();
  const kind=form.dataset.form, values=new FormData(form);
  const submit=form.querySelector('[type=submit]');if(submit)submit.disabled=true;
  try {
    if(kind==='connect-supabase'){
      const next=normalizePublicConfig({supabaseUrl:values.get('supabase_url'),supabasePublishableKey:values.get('supabase_key')});
      if(!next)throw Error('Enter a valid Supabase Project URL and public publishable (sb_publishable_...) or legacy anon (eyJ...) key. Do not use a secret key.');
      localStorage.setItem('vibra-public-supabase',JSON.stringify(next));
      location.replace(AUTH_REDIRECT);return;
    }
    if(kind==='auth'){
      const email=String(values.get('email')||'').trim().toLowerCase(),password=String(values.get('password')||'');
      S.loginEmail=email;
      if(!email||!password)throw Error('Please enter your email and password');
      if(S.authMode==='signup'){
        const username=String(values.get('username')||'').trim().toLowerCase();
        if(!/^[a-z0-9_]{3,24}$/.test(username))throw Error('Username must be 3–24 letters, digits, or underscores');
        // A new visitor is anonymous: profiles are readable only after authentication.
        // Never query a protected table before signUp; the auth.users trigger creates
        // the profile and resolves username collisions to a unique fallback safely.
        const {data,error}=await db.auth.signUp({email,password,options:{data:{username,display_name:String(values.get('display_name')||'').trim()},emailRedirectTo:EMAIL_CONFIRM_REDIRECT}});
        if(error)throw error;
        if(!data.session){toast('Check your email inbox and confirm your address before logging in');S.authMode='login';render();}
        else await bootstrapUser(data.user);
      } else {
        const {data,error}=await db.auth.signInWithPassword({email,password});if(error)throw error;rememberAccount(email);
        await bootstrapUser(data.user);
      }
    }
    if(await modSubmit(kind,values))return;
    if(kind==='reach-admin-search'){await openReachAdmin(String(values.get('query')||''));return;}
    if(kind==='reach-admin-save'){await setAdminReach(String(values.get('account')),Number(values.get('target')));return;}
    if(kind==='create') await publishPost(values);
    if(kind==='edit-profile') await saveProfile(values);
    if(kind==='edit-story') await updateStory(values);
    if(kind==='edit-post') await updatePost(values);
    if(kind==='push-preferences') {
      if(!S.user)throw Error('Sign in before changing notifications');
      const prefs={
        user_id:uid(), enabled:values.has('enabled'),
        messages:values.has('messages'),likes:values.has('likes'),
        comments:values.has('comments'),follows:values.has('follows'),mentions:values.has('mentions'),stories:values.has('stories'),suggestions:values.has('suggestions'),
        updated_at:new Date().toISOString()
      };
      const {error}=await db.from('push_preferences').upsert(prefs,{onConflict:'user_id'});
      if(error)throw error;
      S.pushPreferences={...S.pushPreferences,...prefs};
      if(prefs.enabled&&isAndroidApp) {
        const res=await registerNativePush();
        if(res.token)await saveNativePushToken(res.token);
      }
      toast('Notification preferences saved');
      refreshModal();
      return;
    }
    if(kind==='new-password') {
      const {error}=await db.auth.updateUser({password:String(values.get('password'))});if(error)throw error;
      closeModal();toast('Password updated');
    }
    if(kind==='comment') {const body=String(values.get('body')||'').trim();if(!body)return;await sendComment(form.dataset.postId,body,values.get('parent_id'));}
    if(kind==='message') {const file=document.getElementById('chat-attachment')?.files?.[0];await sendMessage(String(values.get('body')||''),file);}
  }catch(err){onError(err);}finally{if(submit?.isConnected)submit.disabled=false;}
});

let searchTimer=null,searchId=0;
document.addEventListener('input', e=>{
  if(e.target.matches('[data-mention-input]'))mentionPicker(e.target);
  if(e.target.id==='share-search'){
    const term=e.target.value.trim().toLowerCase();const modal=S.modal;
    if(modal?.type==='share-post'){
      const matches=[...S.people.values()].filter(p=>p.id!==uid()&&!S.blocked.has(p.id)&&(p.username?.toLowerCase().includes(term)||p.display_name?.toLowerCase().includes(term))).slice(0,35);
      const host=document.getElementById('share-targets');if(host){host.innerHTML=shareTargetMarkup(matches,modal.postId);icons();hydrateMedia(host);}
      clearTimeout(searchTimer);if(term.length>=2){searchTimer=setTimeout(async()=>{try{
        const result=check(await db.from('profiles').select('*').ilike('username',`%${escapeFilter(term)}%`).limit(30));
        if(S.modal?.type==='share-post' && document.getElementById('share-search')?.value.trim().toLowerCase()===term){result.forEach(p=>S.people.set(p.id,p));const candidates=[...S.people.values()].filter(p=>p.id!==uid()&&!S.blocked.has(p.id)&&p.username?.toLowerCase().includes(term)).slice(0,35);const box=document.getElementById('share-targets');if(box){box.innerHTML=shareTargetMarkup(candidates,S.modal.postId);icons();hydrateMedia(box);}}
      }catch(err){console.warn(err);}},280);}
    }return;
  }

  if(e.target.id==='searchbox'){
    const q=e.target.value;S.searchText=q;clearTimeout(searchTimer);const t=++searchId;
    searchTimer=setTimeout(async()=>{
      try{await doSearch(q);if(t===searchId&&S.view==='search'){const host=document.getElementById('search-results');if(host){host.innerHTML=searchResultsMarkup();icons();hydrateMedia(host);}}}
      catch(err){onError(err);}
    },350);
  }
  if(e.target.id==='dm-search'){
    const q=e.target.value.toLowerCase().trim();
    const people=[...S.people.values()].filter(p=>p.id!==uid()&&(p.username?.includes(q)||p.display_name?.toLowerCase().includes(q))).slice(0,25);
    const el=document.getElementById('dm-results');if(el){el.innerHTML=people.map(p=>`<button data-action="dm-user" data-id="${p.id}" class="result-user">${avatar(p)}<span><strong>${h(p.username)}</strong><small>${h(name(p))}</small></span>${I('send',17)}</button>`).join('')||'<p class="muted">No matching people</p>';icons();}
  }
  if(e.target.id==='chat-filter'){
    const q=e.target.value.toLowerCase();
    document.querySelectorAll('.thread-item').forEach(el=>el.hidden=!(el.dataset.username||'').toLowerCase().includes(q));
  }
});
document.addEventListener('change', async e=>{
  if(e.target.matches('select[data-setting]')){try{await updatePrivacy(e.target.dataset.setting,e.target.value);}catch(err){onError(err);refreshModal();}return;}
  if(e.target.id==='upload-file'){
    let files=[...e.target.files];
    try{
      if(!files.length)return;
      if(S.uploadType!=='post')files=files.slice(0,1);
      if(files.length>10)throw Error('Maximum 10 files per post');
      files.forEach(f=>validateFile(f));
      if(S.uploadType==='reel'&&!files[0].type.startsWith('video/'))throw Error('Please select a video for reels');
      const dialog=document.querySelector('.create-dialog');
      if(dialog){S.modal.caption=dialog.querySelector('[name=caption]')?.value||'';S.modal.location=dialog.querySelector('[name=location]')?.value||'';}
      S.previewFiles.forEach(x=>URL.revokeObjectURL(x.url));S.previewFiles=files.map(file=>({file,url:URL.createObjectURL(file)}));refreshModal();
    }catch(err){onError(err);e.target.value='';}
  }
  if(e.target.id==='avatar-file'){
    const f=e.target.files?.[0];if(!f)return;
    try {validateFile(f,'avatar');const s=document.getElementById('avatar-filename');if(s)s.textContent=f.name;}catch(err){e.target.value='';onError(err);}
  }
  if(e.target.id==='chat-attachment'){
    const f=e.target.files?.[0];if(!f)return;
    try{validateFile(f);const el=document.getElementById('chat-file-label');if(el)el.textContent=`Attached: ${f.name}`;}catch(err){e.target.value='';onError(err);}
  }
});

document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&S.modal){e.preventDefault();closeModal();return;}
  if(studioKeyboard(e))return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&S.user){e.preventDefault();navigate('search').then(()=>document.getElementById('searchbox')?.focus());}
  if(e.key==='ArrowRight'&&S.modal?.type==='story')storyMove(1);
  if(e.key==='ArrowLeft'&&S.modal?.type==='story')storyMove(-1);
});

document.addEventListener('visibilitychange',()=>{
 if(!document.hidden&&S.user&&S.view==='messages'&&S.activeChat)void fetchMessages(S.activeChat).then(()=>render()).catch(()=>{});
 if(document.hidden&&S.view==='reels'){
  captureReelPlayback({persist:true});
  document.querySelectorAll('.reel-vid').forEach(v=>v.pause());
 }else if(!document.hidden&&S.view==='reels'&&!S.modal){
  const video=[...document.querySelectorAll('.reel-vid')].find(v=>v.closest('[data-reel-id]')?.dataset.reelId===S.reelActiveId);
  if(video)void tryPlayReel(video);
 }
});
window.addEventListener('pagehide',()=>{if(S.view==='reels')captureReelPlayback({persist:true});});
window.addEventListener('scroll',updateHomeScrollHistory,{passive:true});

// Each browser Back consumes just one entry. On scrolled Home, it scrolls to the
// top; on secondary pages it opens Home. On Home at top the OS owns the next Back.
window.addEventListener('popstate',()=>{
  if(studioBackClosing){studioBackClosing=false;return;}
  if(!S.user)return;
  if(studioIsOpen()&&!history.state?.vibraStudio){closeModal({fromHistory:true});return;}
  if(history.state?.vibraStudio&&!studioIsOpen()&&!IS_NATIVE_ANDROID&&S.reachAdmin){void openDashboard('reach').catch(onError);return;}
  homeScrollHistorySettling=true;
  if(S.view==='home'){
    scrollHomeToTop();
    requestAnimationFrame(()=>{
      scrollHomeToTop();
      homeScrollHistorySettling=false;
    });
    return;
  }
  S.viewUser=null;S.activeChat=null;
  void loadScreen('home',{fromHistory:true}).finally(()=>{
    requestAnimationFrame(()=>{
      scrollHomeToTop();
      homeScrollHistorySettling=false;
    });
  });
});

// Android-only PKCE callback, delivered by the native appUrlOpen plugin.
if (IS_NATIVE_ANDROID) {
  let handledCode = '';
  window.__VIBRA_HANDLE_NATIVE_AUTH__=async (url)=>{
    const target=new URL(url);
    if(target.protocol!=='vibra:'||target.hostname!=='auth')return;
    const reason=target.searchParams.get('error_description')||target.searchParams.get('error');
    if(reason){onError(Error(reason));return;}
    const code=target.searchParams.get('code');
    if(!code||handledCode===code)return;
    handledCode=code;
    // Exchanges with the PKCE verifier stored in the application's WebView.
    const {data,error}=await db.auth.exchangeCodeForSession(code);
    if(error){handledCode='';onError(error);return;}
    if(data?.user)await bootstrapUser(data.user);
    window.__VIBRA_PENDING_AUTH_URL__=null;
  };
  if(window.__VIBRA_PENDING_AUTH_URL__){
    void window.__VIBRA_HANDLE_NATIVE_AUTH__(window.__VIBRA_PENDING_AUTH_URL__).catch(onError);
  }
}

// ────────── App initialization ──────────
async function initialize() {
  if(!ready||!db){renderSetup();return;}
  setAppHtml(`<main class="loading-screen"><div class="logo-mark">v.</div><h2>Opening Vibra…</h2><p>Checking your account.</p></main>`);
  const params=new URLSearchParams(location.search);
  const fragment=new URLSearchParams(location.hash.slice(1));
  const oauthError=params.get('error_description')||params.get('error')||fragment.get('error_description')||fragment.get('error');
  let sessionReported=false;
  // INITIAL_SESSION is emitted by Supabase once its storage/OAuth restore completes.
  // Do not call getSession() followed by getUser(): both may wait for a token
  // refresh and unnecessarily serialize startup.
  const fallback=setTimeout(()=>{
    if(sessionReported)return;
    sessionReported=true;
    if(!S.user) {
      renderAuth();
      console.warn('Supabase session restore exceeded 5 seconds; sign-in remains available.');
    } else if(!S.me) {
      S.bootError='Your account is taking longer than expected to connect. Retry when online.';
      renderProfileLoading();
    }
  },5000);
  db.auth.onAuthStateChange((event,session)=>{
    // Never call Supabase asynchronously inside this auth callback; defer work.
    if(event==='INITIAL_SESSION'||event==='SIGNED_IN'||event==='SIGNED_OUT'||event==='PASSWORD_RECOVERY'){
      sessionReported=true;clearTimeout(fallback);
    }
    setTimeout(()=>{
      if(event==='PASSWORD_RECOVERY'){
        if(session?.user)void bootstrapUser(session.user).then(()=>showModal('password')).catch(onError);
        return;
      }
      if(event==='SIGNED_OUT'){
        if(S.channel){void db.removeChannel(S.channel);S.channel=null;}
        if(S.chatChannel){void db.removeChannel(S.chatChannel);S.chatChannel=null;}
        resetFastCache({disk:true});S.screenToken++;S.user=null;S.me=null;S.bootError=null;S.feed=[];S.explore=[];S.reels=[];S.stories=[];S.notifications=[];S.activityUnread=0;S.chatUnread=0;S.suggestions=[];S.messages=[];S.conversations=[];S.activeChat=null;S.modal=null;resetMediaCache();S.people.clear();S.posts.clear();S.following.clear();S.blocked.clear();S.saved.clear();S.chatSummaries.clear();S.storyStats.clear();S.pushRegistered=false;render();return;
      }
      if(session?.user&&(!S.user||S.user.id!==session.user.id)) {
        void bootstrapUser(session.user).catch(err=>{onError(err);S.bootError=friendlyAuthError(err);renderProfileLoading();});
      }else if(event==='INITIAL_SESSION'&&!session?.user&&!S.user){
        renderAuth();
      }
    },0);
  });
  if(oauthError) {
    history.replaceState(history.state,'',AUTH_REDIRECT);
    clearTimeout(fallback);sessionReported=true;
    renderAuth();onError(Error(oauthError));
  }
}
initialize();
