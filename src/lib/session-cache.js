// Small, per-account public feed snapshot. Never stores auth tokens, chats, or signed URLs.
export const CACHE_PREFIX='vibra-fast-cache-v2:';
export const PUBLIC_FEED_TTL=10*60*1000;
export const PROFILE_TTL=60*60*1000;
const LIMIT=180000;
const profileFields=['id','username','display_name','avatar_path','is_private','bio','website','comment_privacy','message_privacy','story_audience','is_verified'];
export function selectProfile(p){return Object.fromEntries(profileFields.filter(k=>p?.[k]!==undefined).map(k=>[k,p[k]]));}
export function selectPost(p){
 const fields=['id','user_id','caption','location','is_reel','created_at','liked','likeCount','commentCount'];
 return {...Object.fromEntries(fields.filter(k=>p?.[k]!==undefined).map(k=>[k,p[k]])),reach_priority:false,slide:0,media:(p.media||[]).slice(0,10).map(m=>Object.fromEntries(['id','post_id','storage_path','media_type','position'].filter(k=>m[k]!==undefined).map(k=>[k,m[k]])))};
}
export function makeSnapshot({owner,profile,posts,people,now=Date.now()}){
 const safePeople=new Map();
 const safePosts=[];
 for(const p of (posts||[])){
  const author=people.get(p.user_id);
  if(!author||author.is_private!==false||safePosts.length>=20)continue;
  safePeople.set(author.id,selectProfile(author));safePosts.push(selectPost(p));
 }
 return {owner,time:now,profile:selectProfile(profile),posts:safePosts,people:[...safePeople.values()]};
}
export function cacheKey(scope,owner){return CACHE_PREFIX+scope+':'+owner;}
export function writeSnapshot(storage,key,value){
 try{const json=JSON.stringify(value);if(json.length<=LIMIT)storage.setItem(key,json);return json.length<=LIMIT;}catch{return false;}
}
export function readSnapshot(storage,key,owner,now=Date.now()){
 try{
  const raw=storage.getItem(key);if(!raw||raw.length>LIMIT)return null;
  const x=JSON.parse(raw),age=now-x.time;
  if(x.owner!==owner||x.profile?.id!==owner||!Number.isFinite(age)||age<0||age>PROFILE_TTL)return null;
  const people=age<=PUBLIC_FEED_TTL&&Array.isArray(x.people)?x.people.filter(p=>p?.id&&p.is_private===false).map(selectProfile):[];
  const publicIds=new Set(people.map(p=>p.id));
  const posts=age<=PUBLIC_FEED_TTL&&Array.isArray(x.posts)?x.posts.filter(p=>p?.id&&publicIds.has(p.user_id)).slice(0,20).map(selectPost):[];
  return {profile:selectProfile(x.profile),people,posts};
 }catch{return null;}
}
export function clearSnapshots(storage){try{for(let i=storage.length-1;i>=0;i--){const k=storage.key(i);if(k?.startsWith(CACHE_PREFIX))storage.removeItem(k);}}catch{}}
