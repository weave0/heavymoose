// Listening Room playback-intent regression suite (real Chrome via playwright-core).
//
//   node scripts/e2e-listen-playback.mjs <baseUrl> <chromePath> [--fault] [--only=T1,T5] [--out=file.json] [--sw-dir=<served dir>] [--retries=1]
//   --retries reruns a failed test (max 2); a pass after a retry is reported as FLAKY with the earlier error, never hidden.
//
// Every test drives the real UI buttons (#play, #next, #previous, #seek, #repeat, [data-*]) or the
// handlers the page registered with navigator.mediaSession (captured by wrapping setActionHandler and
// invoked exactly as the browser would for a lock-screen / headset / car command). Invoking a captured
// Media Session handler is a SIMULATION of the OS command, and network failures are SIMULATED with the
// fault-capable test server (scripts/listen-test-server.mjs): /__ctl?rate= throttles audio, /__ctl?drop=
// cuts audio connections. Fault tests are skipped (not passed) when --fault is not given, e.g. on pages.dev.
import {createRequire} from 'node:module';import {pathToFileURL} from 'node:url';import path from 'node:path';import fs from 'node:fs';import os from 'node:os';
const req=createRequire(pathToFileURL(path.join(process.cwd(),'x.js')).href);
const pw=await import(pathToFileURL(req.resolve('playwright-core')).href);const chromium=pw.chromium||pw.default?.chromium;
const args=process.argv.slice(2);const pos=args.filter(a=>!a.startsWith('--'));const opt=k=>{const a=args.find(x=>x.startsWith('--'+k));return a?(a.includes('=')?a.slice(a.indexOf('=')+1):true):null;};
const base=new URL(pos[0]||'http://127.0.0.1:3021/').href;const chrome=pos[1]||'/usr/bin/google-chrome';
const FAULT=!!opt('fault');const RETRIES=Math.max(0,Math.min(2,Number(opt('retries')||0)));const ONLY=opt('only')?String(opt('only')).split(','):null;const OUT=opt('out');const SWDIR=opt('sw-dir');
const KEY='gfv-listening-room-v1';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const catalog=await (await fetch(new URL('catalog.json',base),{cache:'no-store'})).json();
const byId=new Map(catalog.tracks.map(t=>[t.id,t]));const file=id=>byId.get(id).src.replace(/^\.\//,'');
const ctl=async q=>{if(!FAULT)throw new Error('fault server required');const r=await fetch(new URL('__ctl?'+q,base));if(!r.ok)throw new Error('ctl '+r.status);return r.json();};
const browser=await chromium.launch({headless:true,executablePath:chrome,args:['--mute-audio']});
const INIT=()=>{
  window.__ms={};window.__ev=[];
  try{const ms=navigator.mediaSession;const orig=ms.setActionHandler.bind(ms);ms.setActionHandler=(a,h)=>{window.__ms[a]=h;return orig(a,h);};}catch{}
  for(const type of ['playing','pause','ended','error','emptied','loadstart'])document.addEventListener(type,e=>{if(e.target&&e.target.id==='audio')window.__ev.push({type,at:performance.now(),src:(e.target.currentSrc||'').split('/').slice(-3).join('/'),t:e.target.currentTime});},true);
  const n=Number(sessionStorage.getItem('__loads')||0)+1;sessionStorage.setItem('__loads',String(n));window.__load=n;
};
async function open({hash='',sw=true}={}){
  const ctx=await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:true,serviceWorkers:sw?'allow':'block'});
  await ctx.addInitScript(INIT);const page=await ctx.newPage();
  page.on('pageerror',e=>page.__errors=(page.__errors||[]).concat(String(e)));
  await page.goto(new URL(hash,base).href,{waitUntil:'domcontentloaded'});await page.waitForSelector('#play');await page.waitForFunction(()=>document.querySelectorAll('#content button,#content a').length>3);
  return {ctx,page};
}
const st=p=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)||'{}'),KEY);
const au=p=>p.evaluate(()=>{const a=document.querySelector('#audio');return {paused:a.paused,ended:a.ended,t:a.currentTime,d:a.duration,err:a.error?a.error.code:0,ready:a.readyState,src:(a.currentSrc||a.getAttribute('src')||''),label:document.querySelector('#play').getAttribute('aria-label'),ms:navigator.mediaSession?.playbackState,title:document.querySelector('#now-title')?.textContent||'',msTitle:navigator.mediaSession?.metadata?.title||''};});
const cur=async p=>(await p.evaluate(()=>window.__cur?.()))||null;
async function current(p){return p.evaluate(()=>{const a=document.querySelector('#audio');const s=a.getAttribute('src')||'';return s;});}
async function until(p,fn,arg,ms=30000,what='condition'){const t0=Date.now();while(Date.now()-t0<ms){if(await p.evaluate(fn,arg).catch(()=>false))return true;await sleep(150);}throw new Error('timed out waiting for '+what);}
const playingFor=(p,sec,ms=40000)=>until(p,s=>{const a=document.querySelector('#audio');return !a.paused&&a.readyState>=3&&a.currentTime>=s;},sec,ms,'playback past '+sec+'s');
const evCount=(p,type)=>p.evaluate(t=>window.__ev.filter(e=>e.type===t).length,type);
const evSince=(p,type,since)=>p.evaluate(([t,s])=>window.__ev.filter(e=>e.type===t&&e.at>s).length,[type,since]);
const now=p=>p.evaluate(()=>performance.now());
const media=(p,action,details={})=>p.evaluate(([a,d])=>{const h=window.__ms[a];if(!h)throw new Error('no Media Session handler: '+a);h({action:a,...d});},[action,details]); // SIMULATED OS command
const seekPct=(p,pct)=>p.locator('#seek').fill(String(pct)); // real slider input
const albumIds=a=>catalog.tracks.filter(t=>t.albumId===a).map(t=>t.id);
const longAlbum=['fwomp','nutha','pas-de-l-art'].find(a=>albumIds(a).length>=3)||catalog.albums.find(a=>albumIds(a.id).length>=3).id;
async function startAlbumTrack(p,albumId,index=0){
  await p.evaluate(h=>{location.hash=h;},'#album/'+albumId);await p.waitForSelector('#content [data-play]');
  const ids=albumIds(albumId);const id=ids[index<0?ids.length+index:index];
  await p.locator(`#content [data-play="${id}"]`).first().click();return id;
}
async function failCurrent(p,id){ // SIMULATED mid-song network loss for exactly this recording
  await ctl('rate=48000&drop='+encodeURIComponent(file(id)));
  const before=await evCount(p,'error');
  await until(p,b=>window.__ev.filter(e=>e.type==='error').length>b,before,60000,'media error after simulated network loss');
}
const results=[];
async function test(id,name,{fault=false,newOnly=false}={},fn){
  if(ONLY&&!ONLY.includes(id))return;
  if(fault&&!FAULT){results.push({id,name,status:'skipped',reason:'needs --fault test server (range-capable, fault controls); not available on this host'});console.log(`- ${id} SKIPPED ${name}`);return;}
  const attempts=[];
  for(let n=1;n<=1+RETRIES;n++){
    const t0=Date.now();let ctx;
    if(fault)await ctl('rate=48000&drop=');
    try{const out=await fn(o=>{ctx=o.ctx;return o;});attempts.push({ok:true,ms:Date.now()-t0});
      results.push({id,name,status:'pass',ms:Date.now()-t0,proof:out||null,simulation:fault||undefined,attempts:attempts.length>1?attempts:undefined,flaky:attempts.length>1||undefined});
      console.log(`✔ ${id} ${name}`+(attempts.length>1?` (FLAKY: passed on attempt ${n}; earlier: ${attempts[0].error})`:''));return;}
    catch(e){attempts.push({ok:false,ms:Date.now()-t0,error:String(e.message||e).slice(0,300)});if(n>RETRIES){results.push({id,name,status:'fail',error:attempts[attempts.length-1].error,attempts});console.log(`✖ ${id} ${name}\n    ${attempts.map(a=>a.error).join(' | ')}`);}else console.log(`… ${id} attempt ${n} failed (${attempts[n-1].error}); retrying once`);}
    finally{if(FAULT)await ctl('rate=0&drop=').catch(()=>{});if(ctx)await ctx.close().catch(()=>{});}
  }
}
const assert=(c,m)=>{if(!c)throw new Error(m);};

await test('T1','Pause (lock-screen Media Session pause) during a pending retry stays paused',{fault:true},async reg=>{
  const {page}=reg(await open());const id=await startAlbumTrack(page,longAlbum);await playingFor(page,3);
  await failCurrent(page,id);await sleep(300);
  const tp=await now(page);await media(page,'pause');
  await ctl('rate=0&drop=');await sleep(14000);
  const a=await au(page);const resumed=await evSince(page,'playing',tp);const s=await st(page);
  assert(resumed===0,`playback resumed ${resumed}x after the listener paused (stale retry won)`);
  assert(a.paused,'element is playing after pause');assert(s.current===id,'recording changed: '+s.current);
  assert(a.ms!=='playing','media session still reports playing');
  return {afterPauseMs:14000,playingEventsAfterPause:resumed,paused:a.paused,mediaSession:a.ms};
});
await test('T1b','The on-screen button offers Pause while reconnecting, and pressing it cancels the retry',{fault:true},async reg=>{
  const {page}=reg(await open());const id=await startAlbumTrack(page,longAlbum,1);await playingFor(page,3);
  await failCurrent(page,id);await sleep(300);
  const label=(await au(page)).label;assert(/^Pause/.test(label||''),'button does not offer Pause during recovery: '+label);
  const tp=await now(page);await page.click('#play');await ctl('rate=0&drop=');await sleep(14000);
  const resumed=await evSince(page,'playing',tp);const a=await au(page);
  assert(resumed===0&&a.paused,'resumed after on-screen Pause');assert(/^Play/.test(a.label),'button label after pause: '+a.label);
  return {labelDuringRecovery:label,labelAfter:a.label,playingEventsAfterPause:resumed};
});
await test('T2','Stop (Media Session stop) during recovery stays stopped',{fault:true},async reg=>{
  const {page}=reg(await open());const id=await startAlbumTrack(page,longAlbum);await playingFor(page,3);
  await failCurrent(page,id);await sleep(1200);
  const tp=await now(page);await media(page,'stop');await ctl('rate=0&drop=');await sleep(14000);
  const resumed=await evSince(page,'playing',tp);const a=await au(page);
  assert(resumed===0&&a.paused,`playback resumed ${resumed}x after Stop`);
  return {playingEventsAfterStop:resumed,paused:a.paused,mediaSession:a.ms};
});
await test('T3','A same-track seek made during recovery is not undone by the older retry',{fault:true},async reg=>{
  const {page}=reg(await open());const id=await startAlbumTrack(page,longAlbum);await playingFor(page,3);
  const d=(await au(page)).d;await failCurrent(page,id);await sleep(200);
  await seekPct(page,60);const target=d*0.6;await sleep(1500);await ctl('rate=0&drop=');
  await until(page,()=>{const a=document.querySelector('#audio');return !a.paused&&a.readyState>=3&&!a.error;},null,30000,'recovered playback');await sleep(1500);
  const a=await au(page);const s=await st(page);
  assert(s.current===id,'recording changed during recovery: '+s.current);
  assert(Math.abs(a.t-target)<8,`position ${a.t.toFixed(1)}s, expected the seek target ~${target.toFixed(1)}s`);
  return {duration:+d.toFixed(1),seekTarget:+target.toFixed(1),resumedAt:+a.t.toFixed(1)};
});
await test('T4','A retry for the previous recording cannot affect the newly selected one',{fault:true},async reg=>{
  const {page}=reg(await open());const a1=await startAlbumTrack(page,longAlbum);await playingFor(page,3);
  await failCurrent(page,a1);await sleep(200);await page.click('#next');
  const s1=await st(page);const b=s1.current;assert(b&&b!==a1,'Next did not change recording');
  await until(page,()=>{const a=document.querySelector('#audio');return !a.paused&&a.readyState>=3;},null,40000,'new recording playing');
  await ctl('rate=0&drop=');const t1=await now(page);await sleep(12000);
  const a=await au(page);const s=await st(page);
  const reloads=await page.evaluate(([f,t])=>window.__ev.filter(e=>e.type==='loadstart'&&e.at>t&&e.src&&f.endsWith(e.src)).length,[file(a1),t1]);
  const evs=await page.evaluate(t=>window.__ev.filter(e=>e.at>t-20000).map(e=>e.type+'@'+Math.round(e.at)+':'+e.src.split('/').slice(-2).join('/')+':'+e.t.toFixed(1)).join(' '),t1);
  assert(s.current===b,'current changed to '+s.current);assert(a.src.endsWith(file(b)),'element source is not the new recording: '+a.src);
  assert(!a.paused&&a.t>=9,'new recording interrupted or restarted: t='+a.t.toFixed(1)+' paused='+a.paused+' ready='+a.ready+' err='+a.err+' events: '+evs);assert(reloads===0,'old recording reloaded '+reloads+'x');
  return {old:a1,new:b,newPosition:+a.t.toFixed(1),oldReloadsAfter:reloads};
});
await test('T5','Recovery at a nonzero position keeps the same recording and position (no silent skip)',{fault:true},async reg=>{
  const {page}=reg(await open());const id=await startAlbumTrack(page,longAlbum);await playingFor(page,2);
  await seekPct(page,40);await until(page,()=>{const a=document.querySelector('#audio');return !a.paused&&a.readyState>=3&&a.currentTime>a.duration*0.4+2;},null,40000,'playing after seek');
  await failCurrent(page,id);const lost=(await au(page)).t;await sleep(2500);await ctl('rate=0&drop=');
  await until(page,()=>{const a=document.querySelector('#audio');return !a.paused&&a.readyState>=3&&!a.error;},null,40000,'recovered playback');await sleep(1000);
  const a=await au(page);const s=await st(page);
  assert(s.current===id,'recording changed (silent skip) to '+s.current);
  assert(a.t>=lost-3&&a.t<=lost+30,`resumed at ${a.t.toFixed(1)}s; connection was lost at ${lost.toFixed(1)}s`);
  return {lostAt:+lost.toFixed(1),resumedAt:+a.t.toFixed(1),sameRecording:true};
});
await test('T6','Rapid Next/Previous: the last command wins, stale play() completions do not',{fault:true},async reg=>{
  const {page}=reg(await open());await startAlbumTrack(page,longAlbum);await playingFor(page,1);
  await ctl('rate=60000');const seen=[];
  for(const b of ['#next','#next','#next','#next','#previous']){await page.click(b);seen.push((await st(page)).current);}
  const expected=seen[seen.length-1];assert(expected===seen[2],'Previous did not return to the 3rd pick: '+seen.join(' > '));
  await ctl('rate=0');await sleep(9000);
  const a=await au(page);const s=await st(page);const t=byId.get(expected);
  assert(s.current===expected,'final recording '+s.current+' != '+expected);assert(a.src.endsWith(file(expected)),'element source '+a.src);
  assert(!a.paused,'not playing after rapid commands');assert(a.title.includes(t.title)&&a.msTitle===t.title,'now-playing metadata mismatch: '+a.title+' / '+a.msTitle);
  return {sequence:seen,final:expected};
});
await test('T7','Natural endings: shuffle (no repeat), repeat-one, end-of-album stop, continuous advance',{},async reg=>{
  const {page}=reg(await open());const out={};
  const toEnd=async()=>{const d=(await au(page)).d;await media(page,'seekto',{seekTime:Math.max(0,d-1.2)});};
  await page.click('#content [data-shuffle-all]');await playingFor(page,0.5);
  const first=(await st(page)).current;const e0=await evCount(page,'ended');await toEnd();
  await until(page,c=>{const s=JSON.parse(localStorage.getItem('gfv-listening-room-v1'));const a=document.querySelector('#audio');return s.current!==c&&!a.paused;},first,30000,'shuffle advance');
  let s=await st(page);assert(s.current!==first&&s.shuffle,'shuffle did not advance');assert((await evCount(page,'ended'))>e0,'advance was not a natural ending');out.shuffle={from:first,to:s.current};
  while((await st(page)).repeat!=='one')await page.click('#repeat');
  const rid=(await st(page)).current;await playingFor(page,0.2);await toEnd();
  await until(page,()=>{const a=document.querySelector('#audio');return !a.paused&&a.currentTime<5&&a.currentTime>0.2;},null,30000,'repeat-one restart');
  assert((await st(page)).current===rid,'repeat-one changed recording');out.repeatOne=rid;
  while((await st(page)).repeat!=='off')await page.click('#repeat');
  const lastIdx=-1;await page.evaluate(()=>{location.hash='#queue';});await page.waitForSelector('#continuous');
  if(await page.isChecked('#continuous'))await page.click('#continuous');
  if((await st(page)).shuffle)await page.click('#shuffle');
  const last=await startAlbumTrack(page,longAlbum,lastIdx);if((await st(page)).shuffle)await page.click('#shuffle');await playingFor(page,0.3);await toEnd();
  await until(page,()=>document.querySelector('#audio').paused,null,30000,'stop at end of album');await sleep(1500);
  let a=await au(page);s=await st(page);assert(a.paused&&s.current===last,'did not stop on the last song');assert(/^Play/.test(a.label),'button after end: '+a.label);out.endOfAlbumStops=last;
  await page.evaluate(()=>{location.hash='#queue';});await page.waitForSelector('#continuous');if(!await page.isChecked('#continuous'))await page.click('#continuous');
  await startAlbumTrack(page,longAlbum,lastIdx);await playingFor(page,0.3);await toEnd();
  await until(page,l=>{const s=JSON.parse(localStorage.getItem('gfv-listening-room-v1'));return s.current!==l&&!document.querySelector('#audio').paused;},last,30000,'continuous advance');
  s=await st(page);out.continuous={from:last,to:s.current,toAlbum:byId.get(s.current).albumId};assert(byId.get(s.current).albumId!==longAlbum||albumIds(longAlbum).indexOf(s.current)!==albumIds(longAlbum).length-1,'continuous did not leave the finished album');
  return out;
});
await test('T8','Shuffle Everything covers the full catalog with no repeat before the cycle ends',{},async reg=>{
  const {page}=reg(await open());await page.click('#content [data-shuffle-all]');
  await until(page,()=>!!JSON.parse(localStorage.getItem('gfv-listening-room-v1')||'{}').current,null,10000,'shuffle start');
  const s0=await st(page);assert(s0.queue.length===catalog.tracks.length,`queue ${s0.queue.length} != catalog ${catalog.tracks.length}`);
  const seq=[s0.current];
  for(let i=1;i<catalog.tracks.length;i++){const prev=seq[seq.length-1];await page.click('#next');
    await until(page,p=>JSON.parse(localStorage.getItem('gfv-listening-room-v1')).current!==p,prev,5000,'next #'+i);seq.push((await st(page)).current);}
  const uniq=new Set(seq);assert(uniq.size===catalog.tracks.length,`repeat before the cycle ended: ${uniq.size} unique of ${seq.length}`);
  const albumsHit=new Set(seq.map(x=>byId.get(x).albumId));for(const a of ['fwomp','nutha','pas-de-l-art'])if(catalog.albums.some(x=>x.id===a))assert(albumsHit.has(a),'newest album missing: '+a);
  await page.click('#next');const after=(await st(page)).current;assert(after&&byId.has(after),'no next cycle');
  return {cycle:seq.length,unique:uniq.size,albums:albumsHit.size,newestIncluded:['fwomp','nutha','pas-de-l-art'].filter(a=>albumsHit.has(a))};
});
await test('T9','Catalog refresh during playback keeps the recording, position and collections',{},async reg=>{
  const ctx=await browser.newContext({serviceWorkers:'block'});reg({ctx});await ctx.addInitScript(INIT);
  const playIds=albumIds(longAlbum);const drop=catalog.tracks.find(t=>t.albumId!==longAlbum&&t.albumId!==catalog.feature?.albumId);
  const reduced={...catalog,tracks:catalog.tracks.filter(t=>t.id!==drop.id)};let serveReduced=true;
  await ctx.route('**/catalog.json*',r=>serveReduced?r.fulfill({status:200,contentType:'application/json',headers:{'cache-control':'no-store'},body:JSON.stringify(reduced)}):r.fallback());
  const page=await ctx.newPage();await page.goto(base,{waitUntil:'domcontentloaded'});await page.waitForSelector('#content [data-shuffle-all]');
  await startAlbumTrack(page,longAlbum,1);await page.click('#now-like');
  await page.evaluate(()=>{location.hash='#playlists';});await page.click('#content [data-save-queue]');
  const before=await st(page);await playingFor(page,3);const t0=(await au(page)).t;
  serveReduced=false;await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await until(page,n=>JSON.parse(localStorage.getItem('gfv-listening-room-v1')).release?.startsWith(String(n)),catalog.tracks.length,15000,'catalog refresh');
  await sleep(2000);const a=await au(page);const s=await st(page);
  assert(s.current===before.current,'recording changed on refresh');assert(!a.paused&&a.t>t0+1,'playback interrupted by refresh: '+a.t.toFixed(1));
  assert(JSON.stringify(s.likes)===JSON.stringify(before.likes),'likes changed');assert(JSON.stringify(s.playlists.map(p=>[p.id,p.tracks]))===JSON.stringify(before.playlists.map(p=>[p.id,p.tracks])),'playlists changed');
  return {releaseBefore:before.release,releaseAfter:s.release,current:s.current,positionBefore:+t0.toFixed(1),positionAfter:+a.t.toFixed(1),likes:s.likes.length,playlists:s.playlists.length};
});
await test('T10','Likes, playlists and export/import still work (UI)',{},async reg=>{
  const {ctx,page}=reg(await open({hash:'#album/'+longAlbum}));const ids=albumIds(longAlbum).slice(0,2);
  for(const id of ids)await page.click(`#content [data-like="${id}"]`);
  await page.locator(`#content [data-play="${ids[0]}"]`).first().click();await page.evaluate(()=>{location.hash='#playlists';});await page.click('#content [data-save-queue]');
  const s=await st(page);assert(ids.every(i=>s.likes.includes(i)),'likes not saved');assert(s.playlists.length===1,'playlist not created');
  await page.evaluate(()=>{location.hash='#library';});await page.waitForSelector('#content [data-export-library]');
  const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#content [data-export-library]')]);const f=path.join(os.tmpdir(),'hm-backup-'+Date.now()+'.json');await dl.saveAs(f);
  const ctx2=await browser.newContext();await ctx2.addInitScript(INIT);const p2=await ctx2.newPage();await p2.goto(new URL('#library',base).href);await p2.waitForSelector('#content [data-import-library]');
  p2.on('dialog',d=>d.accept());await p2.setInputFiles('#backup-file',f);await until(p2,n=>JSON.parse(localStorage.getItem('gfv-listening-room-v1')||'{}').likes?.length>=n,ids.length,8000,'import');
  const s2=await st(p2);await ctx2.close();
  assert(ids.every(i=>s2.likes.includes(i)),'import lost likes');assert(s2.playlists.some(p=>JSON.stringify(p.tracks)===JSON.stringify(s.playlists[0].tracks)),'import lost the playlist');
  return {likes:s2.likes.length,playlists:s2.playlists.length,backupBytes:fs.statSync(f).size};
});
await test('T11','A service-worker/app update does not reload or interrupt playback',{fault:true},async reg=>{
  assert(SWDIR,'--sw-dir=<directory served by the test server> is required to publish a new sw.js');
  const swPath=path.join(SWDIR,'sw.js');const original=fs.readFileSync(swPath);
  try{
    const {page}=reg(await open());await page.waitForFunction(()=>navigator.serviceWorker.controller!==null,null,{timeout:15000}).catch(()=>{});
    await page.reload();await page.waitForSelector('#content [data-shuffle-all]');await page.waitForFunction(()=>navigator.serviceWorker.controller!==null,null,{timeout:15000});
    const load0=await page.evaluate(()=>window.__load);await startAlbumTrack(page,longAlbum);await playingFor(page,2);
    fs.writeFileSync(swPath,Buffer.concat([original,Buffer.from('\n// test update '+Date.now()+'\n')]));
    const src0=(await au(page)).src;const t0=(await au(page)).t;const p0=await evCount(page,'pause');
    await page.evaluate(()=>{window.__cc=0;navigator.serviceWorker.addEventListener('controllerchange',()=>window.__cc++);});
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))); // the app's own update path (refreshCatalog -> registration.update)
    await until(page,()=>window.__cc>0,null,20000,'new service worker taking control');await sleep(3000);
    const a=await au(page);const load1=await page.evaluate(()=>window.__load).catch(()=>-1);
    assert(load1===load0,'page reloaded during playback');assert(a.src===src0&&!a.paused&&a.t>t0+2,'playback interrupted: t='+a.t.toFixed(1));
    assert((await evCount(page,'pause'))===p0,'a pause occurred during the update');
    return {controllerChanged:true,reloaded:false,positionBefore:+t0.toFixed(1),positionAfter:+a.t.toFixed(1)};
  }finally{fs.writeFileSync(swPath,original);}
});
await test('T12','Missing audio returns a non-cacheable 404, not the app shell (direct and through the service worker)',{},async reg=>{
  const miss=new URL('assets/audio/__missing-'+Date.now()+'.mp3',base).href;const r=await fetch(miss,{cache:'no-store'});const body=await r.text();
  assert(r.status===404,'status '+r.status);assert(/no-store/.test(r.headers.get('cache-control')||''),'cache-control '+r.headers.get('cache-control'));assert(!/app\.js\?v=/.test(body),'got the app shell');
  const {page}=reg(await open());await page.waitForFunction(()=>navigator.serviceWorker.controller!==null,null,{timeout:15000}).catch(()=>{});
  const inPage=await page.evaluate(async u=>{const r=await fetch(u);const b=await r.text();return {status:r.status,cc:r.headers.get('cache-control'),shell:/app\.js\?v=/.test(b),viaSW:!!navigator.serviceWorker.controller};},miss.replace('__missing-','__missing-sw-'));
  assert(inPage.status===404&&!inPage.shell,'through the page: '+JSON.stringify(inPage));
  return {direct:{status:r.status,cacheControl:r.headers.get('cache-control')},page:inPage};
});
await test('T13','Diagnostics: off by default; enable, record, export (no URLs), persist, clear via the Library page',{fault:true},async reg=>{
  const {page}=reg(await open({hash:'#library'}));await page.waitForSelector('#content [data-diag-toggle]',{timeout:5000});
  assert(!(await page.isChecked('#content [data-diag-toggle]')),'diagnostics on by default');await page.click('#content [data-diag-toggle]');
  const id=await startAlbumTrack(page,longAlbum);await playingFor(page,2);await page.click('#play');await sleep(300);await page.click('#play');await playingFor(page,2.5);
  await failCurrent(page,id);await sleep(1500);await ctl('rate=0&drop=');await until(page,()=>{const a=document.querySelector('#audio');return !a.paused&&a.readyState>=3;},null,30000,'recovered');
  await page.click('#next');await sleep(500);
  await page.evaluate(()=>{location.hash='#library';});await page.waitForSelector('#content [data-diag-export]:not([disabled])');
  const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#content [data-diag-export]')]);const text=fs.readFileSync(await dl.path(),'utf8');const ex=JSON.parse(text);
  const types=new Set(ex.events.map(e=>e.type));for(const t of ['diagnostics-on','play-request','cmd','media-error','retry-scheduled','retry-recovered'])assert(types.has(t),'missing event '+t+' in '+[...types]);
  assert(!/https?:\/\/|\/assets\/|\.mp3/.test(text),'export contains a URL or path');assert(ex.app&&ex.tracks===catalog.tracks.length,'export metadata');
  await page.reload();await page.waitForSelector('#content [data-diag-toggle]');assert(await page.isChecked('#content [data-diag-toggle]'),'setting not persisted');
  page.once('dialog',d=>d.accept());await page.click('#content [data-diag-clear]');await sleep(300);
  const left=await page.evaluate(()=>JSON.parse(localStorage.getItem('gfv-listening-room-diag-v1')).events.length);assert(left===0,'clear left '+left);
  return {events:ex.events.length,types:[...types].sort(),bytes:text.length};
});
await test('T14','Delayed media events cannot change a playing source or override Pause',{},async reg=>{
  const {page}=reg(await open({hash:'#album/mooseium'}));
  await page.click('#content [data-start="mooseium"]');await playingFor(page,0.5);
  const id=(await st(page)).current;
  // Deliberately SIMULATED stale events, delivered after the element has resumed.
  await page.evaluate(()=>{const a=document.querySelector('#audio');a.dispatchEvent(new Event('pause'));a.dispatchEvent(new Event('ended'));});
  await sleep(500);let a=await au(page);
  assert(!a.paused&&a.ms==='playing'&&/^Pause/.test(a.label),'stale event changed playback intent');
  assert((await st(page)).current===id,'stale ended skipped the playing song');
  await page.click('#play');await page.evaluate(()=>document.querySelector('#audio').dispatchEvent(new Event('ended')));
  await sleep(500);a=await au(page);
  assert(a.paused&&/^Play/.test(a.label)&&(await st(page)).current===id,'late ended overrode Pause');
  return {simulatedDelayedEvents:true,track:id,pausedAfterCommand:a.paused};
});
await test('T15','Mooseium: four real media endings in order with normal autoplay policy',{},async reg=>{
  const {page}=reg(await open({hash:'#album/mooseium'}));
  await page.click('#content [data-start="mooseium"]');
  const ids=catalog.albums.find(a=>a.id==='mooseium').tracks,seen=[];
  for(let i=0;i<4;i++){
    await playingFor(page,0.4);assert((await st(page)).current===ids[i],'wrong album sequence');seen.push(ids[i]);
    const before=await evCount(page,'ended'),d=(await au(page)).d;
    await media(page,'seekto',{seekTime:d-0.8});
    await until(page,id=>{const s=JSON.parse(localStorage.getItem('gfv-listening-room-v1'));return s.current===id&&!document.querySelector('#audio').paused;},ids[i+1],30000,'album auto-advance');
    assert((await evCount(page,'ended'))>before,'must advance through a real media ended event');
  }
  return {seen,next:(await st(page)).current,realEndings:4,acceleratedBySeeking:true,physicalDevice:false};
});
await browser.close();
const summary={base,fault:FAULT,retries:RETRIES,flaky:results.filter(r=>r.flaky).map(r=>r.id),ranAt:new Date().toISOString(),catalogTracks:catalog.tracks.length,pass:results.filter(r=>r.status==='pass').length,fail:results.filter(r=>r.status==='fail').length,skipped:results.filter(r=>r.status==='skipped').length,results};
if(OUT)fs.writeFileSync(OUT,JSON.stringify(summary,null,2));
console.log(`\n${summary.pass} passed, ${summary.fail} failed, ${summary.skipped} skipped`);process.exit(summary.fail?1:0);
