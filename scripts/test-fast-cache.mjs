import assert from 'node:assert/strict';
import {makeSnapshot,readSnapshot,writeSnapshot,cacheKey,clearSnapshots,PUBLIC_FEED_TTL} from '../src/lib/session-cache.js';
const m=new Map(),storage={get length(){return m.size},key:i=>[...m.keys()][i],getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};
const a={id:'a',username:'a',is_private:false},b={id:'b',username:'b',is_private:true},people=new Map([['a',a],['b',b]]);
const x=makeSnapshot({owner:'a',profile:{...a,access_token:'never'},people,posts:[{id:'p',user_id:'a',caption:'public',media:[{storage_path:'a/p',signedUrl:'secret'}],reach_priority:true},{id:'private',user_id:'b',caption:'private'}],now:1000});
assert.equal(x.posts.length,1);assert.equal(x.posts[0].reach_priority,false);assert.equal(x.profile.access_token,undefined);assert.equal(x.posts[0].media[0].signedUrl,undefined);
const k=cacheKey('project','a');assert.ok(writeSnapshot(storage,k,x));assert.equal(readSnapshot(storage,k,'a',1001).posts.length,1);assert.equal(readSnapshot(storage,k,'b',1001),null);assert.equal(readSnapshot(storage,k,'a',1001+PUBLIC_FEED_TTL).posts.length,0);clearSnapshots(storage);assert.equal(storage.length,0);
console.log('Account cache isolation, public-only content, expiry and token exclusion passed.');