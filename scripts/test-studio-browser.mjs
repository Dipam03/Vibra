import {createRequire} from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {getReelSheetRect} from '../src/lib/reel-sheet-layout.js';
const require=createRequire(import.meta.url),{chromium}=require('playwright');
const styles=fs.readFileSync('src/styles.css','utf8').replace(/@import\s+url\([^)]*\);?/g,'')+'\n'+fs.readFileSync('src/legacy/moderation.css','utf8');
const source=fs.readFileSync('src/legacy/social-engine.js','utf8');
const fixture=source.slice(source.indexOf('function studioItems'),source.indexOf('async function purgeRemovedMedia'));
const browser=await chromium.launch({...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{}),headless:true,args:['--no-sandbox']});
try{
 for(const [width,height] of [[1440,900],[900,800],[390,844]]){
  const page=await browser.newPage({viewport:{width,height}});
  await page.setContent('<style>'+styles+'</style><div class="app-shell view-reels"><main class="center-panel"><div class="reels-page"><div class="reel-scroll"><article class="reel-item"><div class="reel-video"><video class="reel-vid"></video></div></article></div></div></main><div class="modal-backdrop reel-comment-backdrop"><div class="dialog comments-dialog reel-comment-sheet"><div class="reel-sheet-handle"></div><div class="detail-side"><div class="dialog-head detail-user">Comments</div><div class="detail-comments">Example</div><form class="detail-reply"><input></form></div></div></div></div>');
  const rect=await page.locator('.reel-video').evaluate(el=>({left:el.getBoundingClientRect().left,width:el.getBoundingClientRect().width,top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom}));
  const g=getReelSheetRect(rect,width,height);
  assert.ok(g);
  await page.locator('.reel-comment-sheet').evaluate((el,g)=>{for(const [key,val] of Object.entries(g))el.style.setProperty('--vibra-reel-sheet-'+key,val+'px')},g);
  await page.waitForTimeout(300);
  const sheet=await page.locator('.reel-comment-sheet').boundingBox();
  assert.ok(Math.abs(sheet.width-rect.width)<=1,'width mismatch '+JSON.stringify({sheet,rect}));
  assert.ok(Math.abs(sheet.x-rect.left)<=1,'alignment mismatch');
  assert.ok(Math.abs(sheet.y+sheet.height-rect.bottom)<=1,'bottom mismatch');
  console.log('Reel: '+width+'x'+height+' video '+rect.width+'px, comments '+sheet.width+'px, aligned');
  await page.setContent('<style>'+styles+'</style><div id="modal-root"></div>');
  const mock={staffOwner:true,reachAdmin:true,dashboardTab:'reach',adminQuery:'',adminAccounts:[],cases:[],tickets:[],ticket:null,ticketMessages:[],adminAds:[],adminGoogle:{},staffList:[],me:{username:'studioowner'}};
  await page.evaluate(({fixture,mock})=>{
   const h=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),a=h,I=(name,n)=>'<svg class="lucide" width="'+(n||20)+'" height="'+(n||20)+'" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor"/></svg>',num=n=>String(n),dataImg=()=>'',S=mock,IS_NATIVE_ANDROID=false;
   const make=new Function('S','h','a','I','num','dataImg','IS_NATIVE_ANDROID',fixture+'\nreturn {studioShell};')(S,h,a,I,num,dataImg,IS_NATIVE_ANDROID);
   window.fixtureS=S;window.fixtureRender=()=>{document.querySelector('#modal-root').innerHTML=make.studioShell();};window.fixtureRender();
  },{fixture,mock});
  const box=await page.locator('.studio-shell').boundingBox();
  assert.deepEqual([Math.round(box.x),Math.round(box.y),Math.round(box.width),Math.round(box.height)],[0,0,width,height]);
  assert.equal(await page.locator('.studio-reach-card').count(),0);
  for(const tab of ['reach','reports','history','support','ads','team']){
   await page.evaluate(tab=>{const S=window.fixtureS;S.dashboardTab=tab;if(tab==='reach'){S.adminQuery='test';S.adminAccounts=[{id:'1',username:'testuser',display_name:'Test user',target_accounts:4500,reached_accounts:1000,is_private:false}];}else if(tab==='reports'||tab==='history'){S.cases=[{id:'1',target_type:'post',username:'testuser',video:true,status:tab==='reports'?'hidden':'restored',reports:50,reports_today:50,media:[],reasons:[],caption:'Example content'}];}else if(tab==='support'){S.tickets=[{id:'1',username:'test',subject:'Example issue',status:'open',updated_at:'2026-01-01'}];}else if(tab==='team'){S.staffList=[{id:'1',username:'staff'}];}window.fixtureRender();},tab);
   const metrics=await page.locator('.studio-content').evaluate(el=>({scrollWidth:el.scrollWidth,clientWidth:el.clientWidth}));
   assert.ok(metrics.scrollWidth<=metrics.clientWidth+1,tab+' horizontal overflow: '+JSON.stringify(metrics));
   assert.equal(await page.locator('.studio-nav-item.selected').count(),1);
   assert.ok(await page.locator('#studio-title').isVisible());
  }
  await page.evaluate(()=>{window.fixtureS.staffOwner=false;window.fixtureS.dashboardTab='reach';window.fixtureRender()});
  assert.equal(await page.locator('[data-tab="team"]').count(),0);
  console.log('Studio: '+width+'x'+height+' full viewport, all six sections, no horizontal overflow, employee tools restricted');
  await page.close();
 }
}finally{await browser.close();}
