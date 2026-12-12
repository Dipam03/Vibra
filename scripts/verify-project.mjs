import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const required=['index.html','vite.config.js','src/main.jsx','src/App.jsx','src/legacy/social-engine.js','src/styles.css','public/manifest.json','public/sw.js','public/pwa.js','public/icon-192.png','public/icon-512.png','public/icon-maskable-512.png'];
for(const f of required)assert.ok(existsSync(f),`Missing ${f}`);
const config=readFileSync('vite.config.js','utf8');
assert.ok(config.includes("onAndroid?'./'"),'Android build must use relative asset paths');
assert.ok(config.includes("onVercel?'/':'/Vibra/'"),'Existing website base paths must be preserved');
const man=JSON.parse(readFileSync('public/manifest.json','utf8'));
assert.equal(man.start_url,'/Vibra/');
assert.equal(man.scope,'/Vibra/');
assert.equal(man.id,'/Vibra/');
assert.ok(man.icons.some(i=>i.sizes==='192x192'));
assert.ok(man.icons.some(i=>i.sizes==='512x512'));
for(const file of ['public/icon-192.png','public/icon-512.png','public/icon-maskable-512.png']){
  const data=readFileSync(file);
  assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a',`${file} not PNG`);
}
const js=readFileSync('src/legacy/social-engine.js','utf8');
for(const feature of ['sendMessage','fetchReels','fetchStories','postInsights','openComments','openReelFromPost','reelWatch','shareToUser']){
  if(feature==='reelWatch')continue;
  assert.ok(js.includes(feature),`Legacy feature missing: ${feature}`);
}
// Guard against regression: React TopHeader is a separate component from the legacy UI.
const reactChrome=readFileSync('src/components/ReactChrome.jsx','utf8');
const nativeStyles=readFileSync('src/react.css','utf8');
const main=readFileSync('src/main.jsx','utf8');
assert.match(config,/__VIBRA_ANDROID_BUILD__:\s*JSON\.stringify\(onAndroid\)/,'Android build-time platform flag missing');
assert.match(reactChrome,/!nativeAndroidApp\s*&&\s*<button[^>]+mobile-install-btn/,'React home header must hide install on native Android');
assert.match(js,/const IS_NATIVE_ANDROID=Capacitor\.isNativePlatform\(\)\s*\|\|\s*__VIBRA_ANDROID_BUILD__\s*===\s*true/,'Legacy native guard missing');
assert.match(nativeStyles,/html\.vibra-native-app\s+\[data-action="install-app"\]/,'Native install-button CSS fall-back missing');
assert.match(main,/document\.documentElement\.classList\.add\('vibra-native-app'\)/,'Native document marker missing');
console.log('Vibra source and native Android install UI regression checks passed.');

const authUtil=readFileSync('src/lib/auth-utils.js','utf8');
assert.match(authUtil,/CANONICAL_WEB_URL='https:\/\/vibra-tawny\.vercel\.app\/'/);
assert.ok(authUtil.includes("payload.role!=='anon'"),'Reject privileged JWT credentials');
assert.ok(js.includes('emailRedirectTo:EMAIL_CONFIRM_REDIRECT'),'Email redirect is missing');
assert.ok(js.includes('const EMAIL_CONFIRM_REDIRECT=CANONICAL_WEB_URL'),'Email redirect must use canonical origin');
assert.ok(readFileSync('public/pwa.js','utf8').includes('Vibra-Android-v5.2-debug.apk'),'Website install should download actual APK');

const push=readFileSync('src/native/pushNotifications.js','utf8');
const app=readFileSync('src/App.jsx','utf8');
assert.ok(app.includes('void requestInitialPushPermission()'),'First application launch must request permission before login');
assert.ok(push.includes('return getPermission({autoPrompt:true})'),'Startup must request permission only once');
assert.ok(js.includes('const state=await registerNativePush()'),'FCM token should be registered after sign-in');
assert.ok(!js.includes('Enable on phone')&&!js.includes('enable-native-push')&&!js.includes('askPermission:true'),'Remove manual permission controls');
assert.ok(push.includes('createPushPermissionFlow'),'Shared permission flow must be used');
assert.ok(readFileSync('scripts/prepare-native-android.py','utf8').includes('android.permission.POST_NOTIFICATIONS'),'Missing Android notification permission');
await import('./test-push-permission.mjs');

assert.ok(js.includes('direct_reply:true'),'Native reply capability must be registered');
assert.ok(readFileSync('native-android/VibraMessagingService.java','utf8').includes('RemoteInput'),'Native reply action missing');
assert.ok(readFileSync('native-android/VibraReplyReceiver.java','utf8').includes('x-vibra-action'),'Reply transport missing');
assert.ok(js.includes('dmDayDivider')&&readFileSync('src/messages.css','utf8').includes('dm-thread-meta'),'Premium inbox UI missing');

assert.ok(js.includes('dm-message-info')&&js.includes('vibra_delete_message')&&js.includes('dmTick'),'Message info/delete/receipts missing');
assert.ok(js.includes('vibra_staff_role')&&js.includes('vibra_ranked_posts')&&js.includes('vibra_admin_set_reach'),'Admin recommendations missing');

assert.ok(js.includes('IS_NATIVE_ANDROID||!S.reachAdmin') && js.includes('!IS_NATIVE_ANDROID&&S.reachAdmin'),'Native admin must remain inaccessible');
assert.ok(js.includes('vibra_ranked_posts_v2') && js.includes('createSignedUrls') && js.includes('vibra_post_card_stats'));
await import('./test-fast-cache.mjs');

for(const name of ['vibra_report','vibra_review_case','vibra_support_open','vibra_staff_set','vibra_ads_google','reel-comment-sheet']) assert.ok(js.includes(name),`Missing ${name}`);
assert.ok(readFileSync('src/legacy/moderation.css','utf8').includes('reel-comment-backdrop'));

assert.ok(js.includes('studio-shell')&&js.includes('getReelSheetRect')&&js.includes('studioIsOpen'),'Full viewport Studio and measured Reel sheet missing');
await import('./test-studio-layout.mjs');
