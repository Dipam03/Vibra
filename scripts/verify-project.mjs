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

assert.ok(js.includes('dm-message-info')&&js.includes('vibra_delete_message')&&js.includes('dmTick'),'Message info/delete/receipts missing');
assert.ok(js.includes('vibra_staff_role')&&js.includes('vibra_ranked_posts')&&js.includes('vibra_admin_set_reach'),'Admin recommendations missing');

assert.ok(js.includes('IS_NATIVE_ANDROID||!S.reachAdmin') && js.includes('!IS_NATIVE_ANDROID&&S.reachAdmin'),'Native admin must remain inaccessible');
assert.ok(js.includes('vibra_ranked_posts_v2') && js.includes('createSignedUrls') && js.includes('vibra_post_card_stats'));
await import('./test-fast-cache.mjs');

for(const name of ['vibra_report','vibra_review_case','vibra_support_open','vibra_staff_set','vibra_ads_google','reel-comment-sheet']) assert.ok(js.includes(name),`Missing ${name}`);
assert.ok(readFileSync('src/legacy/moderation.css','utf8').includes('reel-comment-backdrop'));

assert.ok(js.includes('studio-shell')&&js.includes('getReelSheetRect')&&js.includes('studioIsOpen'),'Full viewport Studio and measured Reel sheet missing');
await import('./test-studio-layout.mjs');
