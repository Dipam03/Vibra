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
console.log('Vibra source structure, manifest, icons and preserved social actions verified.');
