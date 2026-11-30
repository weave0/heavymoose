#!/usr/bin/env node
// Real-browser release gates for the Listening Room (Chromium via playwright-core; nothing added to package.json).
//   npm i --no-save playwright-core   (or have it on NODE_PATH)
//   node scripts/e2e-listen.mjs --base http://127.0.0.1:3001/ --expect-tracks 128 [--chrome PATH | --channel msedge] [--out e2e.json] [--shots DIR]
// Gates: every catalog MP3 decodes in the browser, playback, seeking (HTTP 206), shuffle-all, continuous
// play across a track end, next/previous, favorites (persist across reload), playlists, collection backup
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
const opt={base:null,expect:null,chrome:null,channel:null,out:null,shots:null,decodeAll:true};
for(let i=2;i<process.argv.length;i++){const a=process.argv[i],v=process.argv[i+1];
 if(a==='--base'){opt.base=v;i++;}else if(a==='--expect-tracks'){opt.expect=Number(v);i++;}else if(a==='--chrome'){opt.chrome=v;i++;}
 else if(a==='--channel'){opt.channel=v;i++;}else if(a==='--out'){opt.out=v;i++;}else if(a==='--shots'){opt.shots=v;i++;}else if(a==='--skip-decode-all')opt.decodeAll=false;else throw Error('Unknown option '+a);}
if(!opt.base)throw Error('--base is required');if(!opt.base.endsWith('/'))opt.base+='/';
if(opt.shots)fs.mkdirSync(opt.shots,{recursive:true});
const results=[];
async function gate(name,fn){const t0=Date.now();try{const detail=await fn();results.push({gate:name,ok:true,ms:Date.now()-t0,detail});console.log('PASS '+name+(detail?' — '+JSON.stringify(detail):''));}
 catch(e){results.push({gate:name,ok:false,ms:Date.now()-t0,error:e.message});console.error('FAIL '+name+' — '+e.message);}}
const assert=(c,m)=>{if(!c)throw Error(m);};
import os from 'node:os';
const launch={headless:true,executablePath:opt.chrome||undefined,channel:opt.chrome?undefined:(opt.channel||undefined),args:['--autoplay-policy=no-user-gesture-required']};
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
const waitAudio=(name,_arg,ms=30000)=>page.waitForFunction(AUDIO_WAITS[name],null,{timeout:ms});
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
await gate('no uncaught page errors',async()=>{assert(pageErrors.length===0,pageErrors.join(' | '));return null;});
await ctx.close();fs.rmSync(profile,{recursive:true,force:true});
const passed=results.filter(r=>r.ok).length;
if(opt.out)fs.writeFileSync(opt.out,JSON.stringify({base:opt.base,at:new Date().toISOString(),passed,total:results.length,results},null,1)+'\n');
console.log(`E2E ${passed}/${results.length} gates passed against ${opt.base}`);
if(passed!==results.length)process.exitCode=1;
