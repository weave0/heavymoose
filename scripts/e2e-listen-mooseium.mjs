// Mooseium release gates (first Heavy Moose app-exclusive album): home feature and badge, album title,
// cover and track order, no download affordance, playback of the first exclusive, a returning 178-song
// client upgrading to the full catalog with its saved favorites and playlists intact, shuffle across the
// whole catalog, mobile layout, and a missing exclusive MP3 answering a no-store 404.
//   node scripts/e2e-listen-mooseium.mjs --base <url> --old-catalog <previous release catalog.json> [--chrome <exe>] [--out f] [--shots dir]
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {createRequire} from 'node:module';import {pathToFileURL} from 'node:url';
let chromium;
for(const base of [import.meta.url,pathToFileURL(path.join(process.cwd(),'x.js')).href]){for(const name of ['playwright-core','playwright']){try{const m=await import(pathToFileURL(createRequire(base).resolve(name)).href);chromium=m.chromium||m.default?.chromium;if(chromium)break;}catch{}}if(chromium)break;}
if(!chromium)throw Error('playwright-core not found');
const opt={base:null,old:null,chrome:null,out:null,shots:null,first:'Poofs For Blazin',last:'Song Song'};
for(let i=2;i<process.argv.length;i++){const a=process.argv[i],v=process.argv[i+1];
 if(a==='--base'){opt.base=v;i++;}else if(a==='--old-catalog'){opt.old=v;i++;}else if(a==='--chrome'){opt.chrome=v;i++;}else if(a==='--out'){opt.out=v;i++;}else if(a==='--shots'){opt.shots=v;i++;}else throw Error('Unknown option '+a);}
if(!opt.base||!opt.old)throw Error('--base and --old-catalog are required');if(!opt.base.endsWith('/'))opt.base+='/';if(opt.shots)fs.mkdirSync(opt.shots,{recursive:true});
const results=[];const assert=(c,m)=>{if(!c)throw Error(m);};
async function gate(name,fn){const t0=Date.now();try{const detail=await fn();results.push({gate:name,ok:true,ms:Date.now()-t0,detail});console.log('PASS '+name+(detail?' — '+JSON.stringify(detail):''));}catch(e){results.push({gate:name,ok:false,ms:Date.now()-t0,error:e.message});console.error('FAIL '+name+' — '+e.message);}}
const launch={headless:true,executablePath:opt.chrome||undefined,args:['--autoplay-policy=no-user-gesture-required']};
const old=JSON.parse(fs.readFileSync(opt.old,'utf8'));
const catalog=await (await fetch(new URL('catalog.json',opt.base),{cache:'no-store'})).json();
// The current shell cache name comes from the deployed service worker (it changes with each app version).
const SHELL_CACHE=(await (await fetch(new URL('sw.js',opt.base),{cache:'no-store'})).text()).match(/gfv-room-shell-v\d+/)[0];
const album=catalog.albums.find(a=>a.appExclusive===true&&a.exclusiveReleaseNumber===1);
const byId=new Map(catalog.tracks.map(t=>[t.id,t]));
const exclusive=album?album.tracks.map(id=>byId.get(id)):[];
const KEY='gfv-listening-room-v1';
const browser=await chromium.launch(launch);const ctx=await browser.newContext({viewport:{width:1280,height:860}});const page=await ctx.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const state=p=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)||'{}'),KEY);
await gate('catalog: Mooseium is app-exclusive release 1 with 18 restricted songs, '+opt.first+' first',async()=>{
 assert(album,'no appExclusive album with exclusiveReleaseNumber 1');assert(album.title==='Mooseium','title '+album.title);
 assert(exclusive.length===18&&exclusive.every(Boolean),'tracks '+exclusive.length);assert(exclusive[0].title===opt.first&&exclusive[17].title===opt.last,'order '+exclusive[0].title+' … '+exclusive[17].title);
 assert(exclusive.every(t=>t.downloadAllowed===false),'a Mooseium track allows downloads');assert(catalog.tracks.length===old.tracks.length+18,`catalog ${catalog.tracks.length} vs old ${old.tracks.length}+18`);
 const oldIds=old.tracks.map(t=>t.id);assert(oldIds.every((id,i)=>catalog.tracks[i].id===id&&catalog.tracks[i].src===old.tracks[i].src),'previous tracks not preserved as an ordered prefix');
 return {album:album.id,tracks:exclusive.length,catalog:catalog.tracks.length,previous:old.tracks.length,releaseDate:album.releaseDate};});
await gate('home shows the FIRST APP-EXCLUSIVE ALBUM feature with the Mooseium cover',async()=>{
 const r=await page.goto(opt.base,{waitUntil:'networkidle'});assert(r.ok(),'status '+r.status());await page.waitForSelector('[data-shuffle-all]');
 const f=await page.evaluate(()=>{const s=document.querySelector('.exclusive-feature');if(!s)return null;const img=s.querySelector('img');return {eyebrow:s.querySelector('.eyebrow')?.textContent,title:s.querySelector('#first-exclusive-title')?.textContent,href:s.querySelector('a')?.getAttribute('href'),img:img&&{w:img.naturalWidth,h:img.naturalHeight,complete:img.complete,src:img.getAttribute('src')},text:s.textContent.replace(/\s+/g,' ').trim().slice(0,200)};});
 assert(f,'no .exclusive-feature on home');assert(/FIRST APP-EXCLUSIVE ALBUM/.test(f.eyebrow),'eyebrow '+f.eyebrow);assert(f.title==='Mooseium','title '+f.title);assert(f.href==='#album/'+album.id,'link '+f.href);
 assert(f.img&&f.img.complete&&f.img.w===1254&&f.img.h===1254,'cover did not load at 1254x1254: '+JSON.stringify(f.img));
 assert((await page.textContent('#content')).includes(catalog.tracks.length+' playable songs'),'home does not show '+catalog.tracks.length+' playable songs');
 if(opt.shots)await page.screenshot({path:path.join(opt.shots,'mooseium-home.png')});return f;});
await gate('album page: title, APP EXCLUSIVE badge, cover, 18 songs in approved order, no download links',async()=>{
 await page.goto(opt.base+'#album/'+album.id);await page.waitForSelector('tr[data-track]');
 await page.waitForFunction(()=>{const i=document.querySelector('.detail img');return i&&i.complete&&i.naturalWidth>0;},null,{timeout:15000,polling:200}).catch(()=>{});
 const d=await page.evaluate(()=>({h1:document.querySelector('.detail h1')?.textContent,badge:document.querySelector('.detail .app-exclusive')?.textContent,cover:(i=>i&&{w:i.naturalWidth,src:i.getAttribute('src')})(document.querySelector('.detail img')),rows:[...document.querySelectorAll('tr[data-track]')].map(r=>({id:r.dataset.track,n:r.cells[0].textContent,title:r.querySelector('.song-title')?.childNodes[0]?.textContent})),downloads:document.querySelectorAll('#content a[download]').length}));
 assert(d.h1==='Mooseium','h1 '+d.h1);assert(d.badge==='APP EXCLUSIVE','badge '+d.badge);assert(d.cover&&d.cover.w===1254,'cover '+JSON.stringify(d.cover));
 assert(d.rows.length===18,'rows '+d.rows.length);assert(d.rows.every((r,i)=>r.id===album.tracks[i]&&r.title===exclusive[i].title&&r.n===String(i+1).padStart(2,'0')),'row order differs from the catalog order');
 assert(d.downloads===0,d.downloads+' download links on the Mooseium page');
 if(opt.shots)await page.screenshot({path:path.join(opt.shots,'mooseium-album.png'),fullPage:true});return {rows:18,first:d.rows[0].title,last:d.rows[17].title,downloads:0};});
await gate('the first exclusive plays from its Mooseium URL',async()=>{
 await page.click(`button[data-play="${exclusive[0].id}"]`);
 await page.waitForFunction(()=>{const a=document.querySelector('#audio');return !a.paused&&a.currentTime>1;},null,{timeout:30000,polling:250});
 const a=await page.evaluate(()=>({src:document.querySelector('#audio').currentSrc,t:document.querySelector('#audio').currentTime}));
 assert(a.src.endsWith(exclusive[0].src.replace(/^\.\//,'')),'playing '+a.src);await page.evaluate(()=>document.querySelector('#audio').pause());return a;});
await gate('shuffle everything covers all '+catalog.tracks.length+' songs including all 18 exclusives',async()=>{
 await page.goto(opt.base);await page.waitForSelector('[data-shuffle-all]');await page.click('[data-shuffle-all]');
 await page.waitForFunction(()=>{const a=document.querySelector('#audio');return !a.paused&&a.currentTime>0.5;},null,{timeout:30000,polling:250});
 const s=await state(page);const q=new Set(s.queue);
 assert(s.shuffle===true,'shuffle off');assert(s.queue.length===catalog.tracks.length&&q.size===catalog.tracks.length,'queue '+s.queue.length+' unique '+q.size);
 assert(exclusive.every(t=>q.has(t.id)),'exclusives missing from the shuffled queue');assert(catalog.tracks.every(t=>q.has(t.id)),'catalog songs missing');
 const inOrder=s.queue.every((id,i)=>id===catalog.tracks[i].id);assert(!inOrder,'queue is not shuffled');
 await page.evaluate(()=>document.querySelector('#audio').pause());return {queue:s.queue.length,unique:q.size,exclusivesInQueue:18};});
await gate('returning '+old.tracks.length+'-song client upgrades to '+catalog.tracks.length+' and keeps favorites and playlists',async()=>{
 const b=await chromium.launch(launch);const c=await b.newContext();const p=await c.newPage();
 try{
  await p.goto(opt.base,{waitUntil:'networkidle'});await p.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));await p.reload({waitUntil:'networkidle'});
  assert(await p.evaluate(()=>!!navigator.serviceWorker.controller),'service worker not controlling');
  await p.evaluate(async body=>{for(const name of ['gfv-room-shell-v8',...(await caches.keys())]){const cache=await caches.open(name);await cache.put(new URL('./catalog.json',location.href).href,new Response(body,{headers:{'content-type':'application/json'}}));}},JSON.stringify(old));
  const likes=[old.tracks[1].id,old.tracks[40].id,old.tracks[177].id];const pl={id:'pl-mooseium-qa',name:'Pre-Mooseium mix',ids:[old.tracks[5].id,old.tracks[100].id,old.tracks[150].id]};
  const saved={queue:old.tracks.map(t=>t.id),current:old.tracks[3].id,shuffle:true,repeat:'all',shuffleSeen:[old.tracks[3].id],likes,playlists:[pl],recent:[],upNext:[],continuous:true,volume:.5,time:0,queueSource:'all'};
  await p.goto(opt.base+'manifest.webmanifest');await p.evaluate(([k,s])=>localStorage.setItem(k,JSON.stringify(s)),[KEY,saved]);
  await p.goto(opt.base,{waitUntil:'networkidle'});await p.waitForSelector('[data-shuffle-all]');
  await p.waitForFunction(n=>document.querySelector('#content').textContent.includes(n+' playable songs'),catalog.tracks.length,{timeout:20000});
  const s=await state(p);const q=new Set(s.queue);
  assert(s.queue.length===catalog.tracks.length,'queue not rebuilt: '+s.queue.length);assert(exclusive.every(t=>q.has(t.id)),'exclusives missing from rebuilt queue');
  assert(JSON.stringify(s.likes)===JSON.stringify(likes),'favorites changed: '+JSON.stringify(s.likes));
  assert(s.playlists.length===1&&s.playlists[0].name===pl.name&&JSON.stringify(s.playlists[0].ids)===JSON.stringify(pl.ids),'playlist changed: '+JSON.stringify(s.playlists));
  assert(s.current===old.tracks[3].id,'current song lost');
  await p.goto(opt.base+'#likes');await p.waitForTimeout(500);const likedRows=await p.locator('tr[data-track]').count();assert(likedRows===3,'liked rows '+likedRows);
  const sw=await p.evaluate(async shell=>{const names=await caches.keys();const cur=names.find(n=>n===shell);const hit=cur&&await (await caches.open(cur)).match(new URL('./catalog.json',location.href).href);return {names,cachedTracks:hit?(await hit.json()).tracks.length:null};},SHELL_CACHE);
  assert(sw.cachedTracks===catalog.tracks.length,'shell cache still stale: '+sw.cachedTracks);
  return {from:old.tracks.length,to:s.queue.length,likes:s.likes.length,playlist:s.playlists[0].ids.length,release:s.release,cachedCatalogTracks:sw.cachedTracks};
 }finally{await b.close();}});
await gate('mobile (412x915): home and Mooseium album have no sideways scrolling; cover visible',async()=>{
 const b=await chromium.launch(launch);const m=await b.newContext({viewport:{width:412,height:915},deviceScaleFactor:2.625,isMobile:true,hasTouch:true});const p=await m.newPage();const bad=[];
 try{for(const route of ['','#album/'+album.id]){await p.goto(opt.base+route,{waitUntil:'networkidle'});await p.waitForSelector(route?'tr[data-track]':'.exclusive-feature');await p.waitForTimeout(300);
   const o=await p.evaluate(()=>({sw:document.scrollingElement.scrollWidth,w:innerWidth,img:(i=>i&&{w:i.getBoundingClientRect().width,nat:i.naturalWidth})(document.querySelector('.exclusive-feature img, .detail img'))}));
   if(o.sw>o.w+1)bad.push((route||'home')+' '+o.sw+'>'+o.w);if(!o.img||o.img.w<60||o.img.nat!==1254)bad.push((route||'home')+' cover '+JSON.stringify(o.img));
   if(opt.shots)await p.screenshot({path:path.join(opt.shots,'mooseium-mobile-'+(route?'album':'home')+'.png'),fullPage:true});}
  assert(bad.length===0,bad.join('; '));return {routes:2};}finally{await b.close();}});
await gate('a missing Mooseium MP3 answers 404 with Cache-Control no-store',async()=>{
 const u=new URL(exclusive[0].src.replace(/^\.\//,'').replace(/[^/]+$/,'99-does-not-exist.mp3'),opt.base);const r=await fetch(u,{cache:'no-store'});await r.body?.cancel?.();
 const cc=r.headers.get('cache-control')||'';assert(r.status===404,'status '+r.status);assert(/no-store/.test(cc),'cache-control '+cc);return {url:u.pathname,status:r.status,cacheControl:cc};});
await gate('no uncaught page errors',async()=>{assert(errors.length===0,errors.join(' | '));return null;});
await browser.close();
const passed=results.filter(r=>r.ok).length;
if(opt.out)fs.writeFileSync(opt.out,JSON.stringify({base:opt.base,at:new Date().toISOString(),passed,total:results.length,results},null,1)+'\n');
console.log(`MOOSEIUM E2E ${passed}/${results.length} gates passed against ${opt.base}`);if(passed!==results.length)process.exitCode=1;
