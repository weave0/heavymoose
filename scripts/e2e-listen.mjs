#!/usr/bin/env node
// Real-browser release gates for the Listening Room (Chromium via playwright-core; nothing added to package.json).
//   npm i --no-save playwright-core   (or have it on NODE_PATH)
//   node scripts/e2e-listen.mjs --base http://127.0.0.1:3001/ --expect-tracks 128 [--chrome PATH | --channel msedge] [--out e2e.json] [--shots DIR]
// Gates: every catalog MP3 decodes in the browser, playback, seeking (HTTP 206), shuffle-all, continuous
// play across a track end (also with the page hidden), stale-catalog/SW update pickup, next/previous, favorites (persist across reload), playlists, collection backup
// export -> wipe -> import, mobile layout without sideways scrolling, and PWA installability (manifest,
// service worker control, icons, Chrome's own installability check).
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
let chromium;
// Resolve playwright-core from the repo or from the current working directory (npm i --no-save there).
for(const base of [import.meta.url,pathToFileURL(path.join(process.cwd(),'x.js')).href]){
 for(const name of ['playwright-core','playwright']){
  try{const m=await import(pathToFileURL(createRequire(base).resolve(name)).href);chromium=m.chromium||m.default?.chromium;if(chromium)break;}catch{}
 }
 if(chromium)break;
}
if(!chromium)throw Error('playwright-core not found: run npm i --no-save playwright-core in this folder');
const opt={base:null,expect:null,chrome:null,channel:null,out:null,shots:null,decodeAll:true,rangeLimited:false};
for(let i=2;i<process.argv.length;i++){const a=process.argv[i],v=process.argv[i+1];
 if(a==='--base'){opt.base=v;i++;}else if(a==='--expect-tracks'){opt.expect=Number(v);i++;}else if(a==='--chrome'){opt.chrome=v;i++;}
 else if(a==='--channel'){opt.channel=v;i++;}else if(a==='--out'){opt.out=v;i++;}else if(a==='--shots'){opt.shots=v;i++;}else if(a==='--skip-decode-all')opt.decodeAll=false;else if(a==='--range-limited')opt.rangeLimited=true;else throw Error('Unknown option '+a);}
if(!opt.base)throw Error('--base is required');if(!opt.base.endsWith('/'))opt.base+='/';
if(opt.shots)fs.mkdirSync(opt.shots,{recursive:true});
const results=[];
// --range-limited: on a host that is MEASURED to answer Range with 200 + full body (pages.dev), gates that
// need byte-range seeking are recorded as LIMITATION (not proven, not passed) instead of failing. On a host
// that answers 206 the flag changes nothing. Range-dependent gates must then be proven on a 206 host.
const RANGE_GATES=new Set(['seeking jumps via HTTP byte ranges and keeps playing','continuous listening advances automatically at track end','simulated hidden-page flag: continuous play advances from the ended event']);
let hostRange=null;
if(opt.rangeLimited){try{const c=await (await fetch(new URL('catalog.json',opt.base),{cache:'no-store'})).json();const r=await fetch(new URL(c.tracks[0].src.replace(/^\.\//,''),opt.base),{headers:{range:'bytes=0-1023'}});hostRange=r.status;await r.body?.cancel?.();}catch(e){hostRange='error '+e.message;}
 console.log('Range probe on this host: '+hostRange+(hostRange===206?' (ranges supported; --range-limited has no effect)':' (ranges NOT supported: range-dependent gates become LIMITATION)'));}
async function gate(name,fn){const t0=Date.now();try{const detail=await fn();results.push({gate:name,ok:true,ms:Date.now()-t0,detail});console.log('PASS '+name+(detail?' — '+JSON.stringify(detail):''));}
 catch(e){if(opt.rangeLimited&&hostRange===200&&RANGE_GATES.has(name)){results.push({gate:name,ok:null,limitation:'host answers Range with 200; not provable here',ms:Date.now()-t0,error:e.message});console.log('LIMITATION '+name+' — not provable on this host (Range answered 200): '+e.message);return;}
  results.push({gate:name,ok:false,ms:Date.now()-t0,error:e.message});console.error('FAIL '+name+' — '+e.message);}}
const assert=(c,m)=>{if(!c)throw Error(m);};
import os from 'node:os';
const launch={headless:true,executablePath:opt.chrome||undefined,channel:opt.chrome?undefined:(opt.channel||undefined)};
// A persistent (non-incognito) profile: Chrome never reports incognito windows as installable.
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'listen-e2e-'));
const ctx=await chromium.launchPersistentContext(profile,{...launch,viewport:{width:1280,height:860},acceptDownloads:true});
const page=ctx.pages()[0]||await ctx.newPage();
const pageErrors=[];page.on('pageerror',e=>pageErrors.push(e.message));
const ranged=[];page.on('response',r=>{if(/\.mp3(\?|$)/.test(r.url()))ranged.push({url:r.url(),status:r.status(),range:r.request().headers().range||null});});
const state=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('gfv-listening-room-v1')||'{}'));
const audio=()=>page.evaluate(()=>{const a=document.querySelector('#audio');return {src:a.currentSrc,t:a.currentTime,d:a.duration,paused:a.paused,ended:a.ended,err:a.error&&a.error.code};});
// Predicates are real functions (not strings): the app's CSP forbids eval, so string predicates fail on Pages.
const AUDIO_WAITS={
 playing15:()=>{const a=document.querySelector('#audio');return !a.paused&&a.currentTime>1.5;},
 playing1:()=>{const a=document.querySelector('#audio');return !a.paused&&a.currentTime>1;},
 playing05:()=>{const a=document.querySelector('#audio');return !a.paused&&a.currentTime>0.5;},
 seeked58:()=>{const a=document.querySelector('#audio');return a.currentTime>a.duration*0.58&&!a.paused&&!a.seeking;}
};
// Interval polling (not requestAnimationFrame): rAF never runs while the tab is hidden.
const waitAudio=(name,_arg,ms=30000)=>page.waitForFunction(AUDIO_WAITS[name],null,{timeout:ms,polling:250});
let catalog;
await gate('app shell loads over '+new URL(opt.base).protocol+' with catalog',async()=>{
 const r=await page.goto(opt.base,{waitUntil:'networkidle'});assert(r.ok(),'status '+r.status());
 catalog=await page.evaluate(()=>fetch('./catalog.json',{cache:'no-store'}).then(r=>r.json()));
 await page.waitForSelector('[data-shuffle-all]');
 const text=await page.textContent('#content');
 if(opt.expect)assert(catalog.tracks.length===opt.expect,'catalog has '+catalog.tracks.length+' tracks');
 assert(text.includes(catalog.tracks.length+' playable songs'),'discover page does not show the track count');
 return {tracks:catalog.tracks.length,albums:catalog.albums.length};
});
await gate('Watch library search, collection state, and Cinema navigation (no external playback)',async()=>{
 await page.goto(opt.base+'#watch');await page.waitForSelector('[data-watch-search]');
 assert(await page.locator('iframe').count()===0,'unexpected video iframe');
 await page.fill('[data-watch-search]','imma pirate');await page.waitForSelector('[data-watch-results] a[href="#watch/zfSzvucnFX8"]');
 assert(await page.inputValue('[data-watch-search]')==='imma pirate','search focus/value lost');
 await page.click('[data-watch-results] a[href="#watch/zfSzvucnFX8"]');await page.waitForSelector('#cinema-stage');
 assert(await page.locator('iframe').count()===0,'Cinema opened an iframe without consent');
 await page.goBack();await page.waitForSelector('[data-watch-search]');assert(await page.inputValue('[data-watch-search]')==='imma pirate','Back lost Watch search');
 await page.fill('[data-watch-search]','zzzzzz-unmatched');await page.waitForSelector('.watch-empty');
 await page.fill('[data-watch-search]','');await page.click('[data-watch-collection="official"]');
 assert(await page.locator('[data-watch-results] .watch-card').count()>=80,'official collection incomplete');
 await page.goto(opt.base+'#discover');await page.waitForSelector('[data-shuffle-all]');
});
if(opt.decodeAll)await gate('every catalog MP3 decodes in the browser (loadedmetadata, finite duration)',async()=>{
 const out=await page.evaluate(async tracks=>{const bad=[];let total=0;
  for(const t of tracks){const a=new Audio();a.preload='metadata';
   const d=await new Promise(res=>{const done=v=>{a.removeAttribute('src');a.load();res(v);};a.onloadedmetadata=()=>done(a.duration);a.onerror=()=>done(-1);setTimeout(()=>done(-2),30000);a.src=t.src;});
   if(!(d>20&&Number.isFinite(d)))bad.push(t.id+':'+d);else total+=d;}
  return {bad,totalMinutes:Math.round(total/60)};},catalog.tracks.map(t=>({id:t.id,src:t.src})));
 assert(out.bad.length===0,'undecodable: '+out.bad.join(', '));return {decoded:catalog.tracks.length,totalMinutes:out.totalMinutes};
});
await gate('shuffle everything starts real playback',async()=>{
 await page.click('[data-shuffle-all]');
 await waitAudio('playing15',null,45000);
 const s=await state();assert(s.shuffle===true,'shuffle not on');assert(s.repeat==='all','repeat not all');
 assert(await page.getAttribute('#shuffle','aria-pressed')==='true','shuffle button not pressed');
 const a=await audio();return {current:s.current,t:+a.t.toFixed(1),duration:+a.d.toFixed(1)};
});
await gate('Visual Worlds, verified intensity, motion-off and queue continuity',async()=>{
 const before=await state(),t0=(await audio()).t;
 await page.goto(opt.base+'#visualize');await page.waitForSelector('[data-viz-world]');
 await page.waitForFunction(()=>document.querySelector('#viz-source')?.textContent.includes('recording intensity'),null,{timeout:15000});
 for(const id of ['after-dark','infinite-within','crystal-chamber','midnight-ocean','moose-machine','listening-room']){
  await page.selectOption('[data-viz-world]',id);assert(await page.getAttribute('#viz-stage','data-world')===id,'world not applied: '+id);
 }
 await page.click('[data-viz-mode="artwork"]');assert(await page.getAttribute('#viz-stage','data-visual-state')==='still','still artwork keeps moving');
 await page.click('[data-viz-mode="living"]');await page.click('[data-viz-motion]');
 assert(await page.getAttribute('#viz-stage','data-visual-state')==='still','motion-off keeps moving');
 await page.click('[data-viz-motion]');
 await page.emulateMedia({reducedMotion:'reduce'});await page.waitForFunction(()=>document.querySelector('#viz-stage')?.dataset.visualState==='still'&&document.querySelector('[data-viz-motion]')?.disabled);
 await page.emulateMedia({reducedMotion:'no-preference'});await page.waitForFunction(()=>document.querySelector('#viz-stage')?.dataset.visualState==='moving');
 await page.selectOption('[data-viz-world]','after-dark');
 if(opt.shots)await page.screenshot({path:path.join(opt.shots,'after-dark-worlds.png'),fullPage:true});
 const after=await state();assert(after.current===before.current&&JSON.stringify(after.queue)===JSON.stringify(before.queue),'world selection altered queue or song');
 const a=await audio();assert(!a.paused&&a.t>=t0,'world selection interrupted playback');
 await page.goto(opt.base+'#discover');await page.waitForSelector('[data-shuffle-all]');
 return {worlds:6,current:after.current,queue:after.queue.length};
});
await gate('seeking jumps via HTTP byte ranges and keeps playing',async()=>{
 const before=ranged.length;
 await page.$eval('#seek',el=>{el.value='60';el.dispatchEvent(new Event('input',{bubbles:true}));});
 await waitAudio('seeked58',null,30000);
 const t1=(await audio()).t;await page.waitForTimeout(2000);const a=await audio();
 assert(a.t>t1+0.5,'playback did not advance after seek');
 const partial=ranged.filter(r=>r.status===206).length;assert(partial>0,'no 206 responses for audio');
 return {position:+a.t.toFixed(1),of:+a.d.toFixed(1),partialResponses:partial,newRequests:ranged.length-before};
});
await gate('continuous listening advances automatically at track end',async()=>{
 const s0=(await state()).current;
 await page.evaluate(()=>{const a=document.querySelector('#audio');a.currentTime=Math.max(0,a.duration-2.5);});
 await page.waitForFunction(id=>JSON.parse(localStorage.getItem('gfv-listening-room-v1')).current!==id,s0,{timeout:30000});
 await waitAudio('playing1',null,45000);
 const s1=(await state()).current;assert(s1&&s1!==s0,'did not advance');return {from:s0,to:s1};
});
await gate('simulated hidden-page flag: continuous play advances from the ended event',async()=>{
 // Hide the player tab the way a locked phone does (another tab in front); if this Chrome build keeps
 // the tab visible, fall back to overriding document.visibilityState and firing visibilitychange.
 const cover=await ctx.newPage();await cover.goto('about:blank');await cover.bringToFront();await page.waitForTimeout(500);
 let method='background tab';
 if(await page.evaluate(()=>document.visibilityState)!=='hidden'){
  method='visibilityState override';
  await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});
 }
 try{
  if((await audio()).paused){await page.evaluate(()=>document.querySelector('#audio').play());}
  await waitAudio('playing05',null,30000);
  const s0=(await state()).current;
  await page.evaluate(()=>{const a=document.querySelector('#audio');a.currentTime=Math.max(0,a.duration-2.5);});
  await page.waitForFunction(id=>JSON.parse(localStorage.getItem('gfv-listening-room-v1')).current!==id,s0,{timeout:30000,polling:250});
  await waitAudio('playing1',null,45000);
  const after=await page.evaluate(()=>({vis:document.visibilityState,session:navigator.mediaSession?.playbackState,title:navigator.mediaSession?.metadata?.title}));
  const s1=(await state()).current;const t1=catalog.tracks.find(t=>t.id===s1);
  assert(s1&&s1!==s0,'did not advance while hidden');assert(after.vis==='hidden','page was not hidden during the advance');
  assert(after.session==='playing','media session not playing after the advance: '+after.session);
  assert(t1&&after.title===t1.title,'media session metadata not updated: '+after.title);
  return {method,from:s0,to:s1,mediaSession:after.session};
 }finally{await cover.close();await page.bringToFront();await page.evaluate(()=>{delete document.visibilityState;delete document.hidden;});}
});
await gate('next and previous transport',async()=>{
 const a0=(await state()).current;await page.click('#next');
 await page.waitForFunction(id=>JSON.parse(localStorage.getItem('gfv-listening-room-v1')).current!==id,a0,{timeout:15000});
 await waitAudio('playing05',null,45000);
 const a1=(await state()).current;await page.click('#previous');
 await page.waitForFunction(id=>JSON.parse(localStorage.getItem('gfv-listening-room-v1')).current!==id,a1,{timeout:15000});
 return {next:a1,previous:(await state()).current};
});
await gate('favorites persist across reload',async()=>{
 await page.click('#now-like');const id=(await state()).current;
 assert((await state()).likes.includes(id),'like not stored');assert(await page.textContent('#like-count')==='1','like count not 1');
 await page.reload({waitUntil:'networkidle'});await page.waitForSelector('[data-shuffle-all]');
 assert(await page.textContent('#like-count')==='1','like lost after reload');
 await page.goto(opt.base+'#likes');await page.waitForSelector(`tr[data-track="${id}"]`);return {liked:id};
});
await gate('playlists: create, add a song, play it',async()=>{
 await page.goto(opt.base+'#playlists');await page.fill('#playlist-name','Release QA mix');await page.press('#playlist-name','Enter');
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('gfv-listening-room-v1')).playlists.length===1);
 const album=catalog.albums.find(a=>a.id==='word'&&a.tracks.length)||catalog.albums.find(a=>a.tracks.length);
 await page.goto(opt.base+'#album/'+album.id);const tid=album.tracks[2]||album.tracks[0];
 await page.click(`button[data-save="${tid}"]`);await page.click('#save-to-playlist');
 const p=(await state()).playlists[0];assert(p.ids.includes(tid),'song not saved to playlist');
 await page.goto(opt.base+'#playlist/'+p.id);await page.waitForSelector(`tr[data-track="${tid}"]`);
 return {playlist:p.name,songs:p.ids.length};
});
await gate('collection backup: export, then import on a fresh device profile restores likes and playlists',async()=>{
 const before=await state();
 await page.goto(opt.base+'#library');await page.waitForSelector('[data-export-library]');
 const [dl]=await Promise.all([page.waitForEvent('download'),page.click('[data-export-library]')]);
 const file=path.join(opt.shots||os.tmpdir(),'collection-backup-test.json');await dl.saveAs(file);
 const backup=JSON.parse(fs.readFileSync(file,'utf8'));assert(!JSON.stringify(backup).includes('.mp3'),'backup contains media paths');
 // A brand-new browser profile stands in for a new phone: nothing saved until the backup is imported.
 const other=await chromium.launch(launch);const oc=await other.newContext();const op=await oc.newPage();const prompts=[];op.on('dialog',d=>{prompts.push(d.message());d.accept();});
 try{
  await op.goto(opt.base,{waitUntil:'networkidle'});await op.waitForSelector('[data-shuffle-all]');
  assert(await op.textContent('#like-count')==='0','fresh profile is not empty');
  await op.goto(opt.base+'#library');await op.waitForSelector('[data-import-library]');await op.setInputFiles('#backup-file',file);
  await op.waitForFunction(n=>{const s=JSON.parse(localStorage.getItem('gfv-listening-room-v1')||'{}');return (s.likes||[]).length===n.l&&(s.playlists||[]).length===n.p;},{l:before.likes.length,p:before.playlists.length},{timeout:10000});
  const after=await op.evaluate(()=>JSON.parse(localStorage.getItem('gfv-listening-room-v1')));
  assert(JSON.stringify(after.likes)===JSON.stringify(before.likes),'likes differ');
  assert(JSON.stringify(after.playlists.map(p=>[p.name,p.ids]))===JSON.stringify(before.playlists.map(p=>[p.name,p.ids])),'playlists differ');
  await op.reload({waitUntil:'networkidle'});assert(await op.textContent('#like-count')===String(before.likes.length),'import lost after reload');
  return {likes:after.likes.length,playlists:after.playlists.length,backupBytes:fs.statSync(file).size,confirm:prompts[0]};
 }finally{await other.close();}
});
await gate('PWA installability (manifest, icons, service worker, Chrome installability check)',async()=>{
 await page.goto(opt.base,{waitUntil:'networkidle'});
 await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
 await page.reload({waitUntil:'networkidle'});
 const controlled=await page.evaluate(()=>!!navigator.serviceWorker.controller);
 const man=await page.evaluate(async()=>{const href=document.querySelector('link[rel=manifest]').href;const m=await (await fetch(href)).json();const icons=[];for(const i of m.icons){const r=await fetch(new URL(i.src,href));icons.push({src:i.src,sizes:i.sizes,ok:r.ok,type:r.headers.get('content-type')});}return {m,icons,secure:window.isSecureContext};});
 assert(man.secure,'not a secure context');assert(man.m.display==='standalone','display not standalone');
 assert(man.icons.some(i=>i.sizes==='192x192'&&i.ok&&/png/.test(i.type))&&man.icons.some(i=>i.sizes==='512x512'&&i.ok&&/png/.test(i.type)),'192/512 PNG icons missing');
 const cdp=await ctx.newCDPSession(page);const {installabilityErrors}=await cdp.send('Page.getInstallabilityErrors');
 assert(controlled,'service worker does not control the page');
 assert(installabilityErrors.length===0,'Chrome installability errors: '+JSON.stringify(installabilityErrors));
 const sw=await page.evaluate(async()=>{const k=await caches.keys();const out=[];for(const n of k){const c=await caches.open(n);out.push(...(await c.keys()).map(r=>r.url));}return out;});
 assert(!sw.some(u=>/\.mp3/.test(u)),'service worker cached audio');
 return {name:man.m.name,installabilityErrors:0,swControlled:controlled,cachedShellFiles:sw.length};
});
await gate('mobile layout (412x915 touch) has no sideways scrolling and visible controls',async()=>{
 const mobileBrowser=await chromium.launch(launch);const m=await mobileBrowser.newContext({viewport:{width:412,height:915},deviceScaleFactor:2.625,isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'});
 const mp=await m.newPage();const bad=[];
 const playable=catalog.albums.filter(a=>a.tracks.length);const big=playable.reduce((x,a)=>a.tracks.length>x.tracks.length?a:x,playable[0]);
 for(const route of ['','#albums','#album/'+big.id,'#album/'+(catalog.albums.find(a=>a.id==='word'&&a.tracks.length)||playable[0]).id,'#likes','#playlists','#queue','#library']){
  await mp.goto(opt.base+route,{waitUntil:'networkidle'});await mp.waitForTimeout(300);
  const w=await mp.evaluate(()=>({sw:document.documentElement.scrollWidth,iw:innerWidth}));if(w.sw>w.iw+1)bad.push(route+':'+w.sw);
  if(opt.shots)await mp.screenshot({path:path.join(opt.shots,'mobile-'+(route.replace(/[#/]/g,'_')||'home')+'.png')});
 }
 await mp.goto(opt.base+'#album/'+big.id);await mp.tap('button[data-play]');
 await mp.waitForFunction(()=>{const a=document.querySelector('#audio');return !a.paused&&a.currentTime>0.5;},null,{timeout:45000});
 const box=await mp.locator('#play').boundingBox();assert(box&&box.y+box.height<=915&&box.width>=40,'play control off-screen or too small');
 await mp.tap('#expand-player');await mp.waitForTimeout(400);if(opt.shots)await mp.screenshot({path:path.join(opt.shots,'mobile-full-player.png')});
 assert(await mp.evaluate(()=>document.querySelector('#full-player').open),'full-screen player did not open');
 await m.close();await mobileBrowser.close();assert(bad.length===0,'horizontal overflow on '+bad.join(', '));return {routes:8,playControl:Math.round(box.width)+'px'};
});
const BATCH3=['fwomp','nutha','pas-de-l-art'];
const staleCatalog=()=>{const c=structuredClone(catalog);const drop=new Set(c.tracks.filter(t=>BATCH3.includes(t.albumId)).map(t=>t.id));c.tracks=c.tracks.filter(t=>!drop.has(t.id));for(const a of c.albums)a.tracks=a.tracks.filter(id=>!drop.has(id));return c;};
const legacyState=old=>({queue:old.tracks.map(t=>t.id),current:old.tracks[3].id,shuffle:true,repeat:'all',shuffleSeen:[old.tracks[3].id],likes:[old.tracks[1].id],playlists:[],recent:[],upNext:[],continuous:true,volume:.5,time:0});
await gate('installed client with an old cached catalog and a saved pre-release queue picks up the full library',async()=>{
 const old=staleCatalog();assert(old.tracks.length<catalog.tracks.length,'no newer songs to test with');
 const b=await chromium.launch(launch);const c=await b.newContext();const p=await c.newPage();
 try{
  await p.goto(opt.base,{waitUntil:'networkidle'});await p.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await p.reload({waitUntil:'networkidle'});assert(await p.evaluate(()=>!!navigator.serviceWorker.controller),'service worker not controlling');
  // Plant the stale world: an old catalog in every shell cache (old and current names) plus a legacy saved queue.
  await p.evaluate(async ({old,saved})=>{const body=JSON.stringify(old);for(const name of ['gfv-room-shell-v6',...(await caches.keys())]){const cache=await caches.open(name);await cache.put(new URL('./catalog.json',location.href).href,new Response(body,{headers:{'content-type':'application/json'}}));}},{old});
  // Leave the app first (its pagehide handler saves state), then plant the legacy saved queue from a
  // same-origin page that does not run the app, and reopen the app like a returning listener.
  await p.goto(opt.base+'manifest.webmanifest');await p.evaluate(saved=>localStorage.setItem('gfv-listening-room-v1',JSON.stringify(saved)),legacyState(old));
  await p.goto(opt.base,{waitUntil:'networkidle'});await p.waitForSelector('[data-shuffle-all]');
  const text=await p.textContent('#content');assert(text.includes(catalog.tracks.length+' playable songs'),'app shows a stale catalog');
  const s=await p.evaluate(()=>JSON.parse(localStorage.getItem('gfv-listening-room-v1')));
  assert(s.queue.length===catalog.tracks.length,'saved queue not rebuilt: '+s.queue.length);assert(s.queueSource==='all'&&s.release,'release/queueSource not recorded');
  assert(BATCH3.every(al=>s.queue.some(id=>catalog.tracks.find(t=>t.id===id)?.albumId===al)),'new albums missing from the rebuilt queue');
  assert(s.likes.length===1&&s.current===old.tracks[3].id,'likes or current song lost');
  const sw=await p.evaluate(async()=>{const reg=await navigator.serviceWorker.getRegistration();const names=await caches.keys();const cur=names.find(n=>n==='gfv-room-shell-v15');const hit=cur&&await (await caches.open(cur)).match(new URL('./catalog.json',location.href).href);return {script:reg?.active?.scriptURL,names,cachedTracks:hit?(await hit.json()).tracks.length:null};});
  assert(sw.names.includes('gfv-room-shell-v15'),'current shell cache missing: '+sw.names);assert(sw.cachedTracks===catalog.tracks.length,'shell cache still holds a stale catalog: '+sw.cachedTracks);
  return {shown:catalog.tracks.length,queue:s.queue.length,release:s.release,cachedCatalogTracks:sw.cachedTracks};
 }finally{await b.close();}
});
await gate('long-running app adopts a new catalog release when it returns to the foreground',async()=>{
 const old=staleCatalog();
 const b=await chromium.launch(launch);const c=await b.newContext();
 // The page boots against the previous release (fetch shim), then the new release goes live.
 await c.addInitScript(({old,saved})=>{window.__staleCatalog=JSON.stringify(old);if(!localStorage.getItem('gfv-listening-room-v1'))localStorage.setItem('gfv-listening-room-v1',JSON.stringify(saved));const f=window.fetch.bind(window);window.fetch=(u,o)=>{if(window.__staleCatalog&&String(u).includes('catalog.json'))return Promise.resolve(new Response(window.__staleCatalog,{headers:{'content-type':'application/json'}}));return f(u,o);};},{old,saved:legacyState(old)});
 const p=await c.newPage();
 try{
  await p.goto(opt.base,{waitUntil:'networkidle'});await p.waitForSelector('[data-shuffle-all]');
  assert((await p.textContent('#content')).includes(old.tracks.length+' playable songs'),'did not boot on the previous release');
  await p.evaluate(()=>{window.__staleCatalog=null;window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
  await p.waitForFunction(n=>document.querySelector('#content').textContent.includes(n+' playable songs'),catalog.tracks.length,{timeout:20000});
  const s=await p.evaluate(()=>JSON.parse(localStorage.getItem('gfv-listening-room-v1')));
  assert(s.queue.length===catalog.tracks.length&&s.queueSource==='all','queue not rebuilt in place: '+s.queue.length);
  const note=await p.textContent('#notice');
  return {from:old.tracks.length,to:catalog.tracks.length,queue:s.queue.length,notice:note};
 }finally{await b.close();}
});
await gate('no uncaught page errors',async()=>{assert(pageErrors.length===0,pageErrors.join(' | '));return null;});
await ctx.close();fs.rmSync(profile,{recursive:true,force:true});
const passed=results.filter(r=>r.ok===true).length,failed=results.filter(r=>r.ok===false).length,limited=results.filter(r=>r.ok===null).length;
if(opt.out)fs.writeFileSync(opt.out,JSON.stringify({base:opt.base,at:new Date().toISOString(),passed,failed,limitations:limited,hostRange,total:results.length,results},null,1)+'\n');
console.log(`E2E ${passed}/${results.length} gates passed against ${opt.base}`+(limited?`; ${limited} LIMITATION (range-dependent, not proven on this host)`:''));
if(failed)process.exitCode=1;
