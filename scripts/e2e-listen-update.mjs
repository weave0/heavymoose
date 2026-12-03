// Session update from the CURRENT LIVE app to a candidate on the same origin (local 206 server, no
// production fallback): a returning listener's installed shell, saved queue, favorites and playlists must
// survive the switch, the new service worker/cache must take over, and the new player version must load.
//   node scripts/e2e-listen-update.mjs --old-dir <live frozen listen/> --new-dir <candidate listen/> --chrome <exe> [--port 3033] [--out f]
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawn} from 'node:child_process';import {createRequire} from 'node:module';import {pathToFileURL,fileURLToPath} from 'node:url';
let chromium;for(const base of [import.meta.url,pathToFileURL(path.join(process.cwd(),'x.js')).href]){for(const name of ['playwright-core','playwright']){try{const m=await import(pathToFileURL(createRequire(base).resolve(name)).href);chromium=m.chromium||m.default?.chromium;if(chromium)break;}catch{}}if(chromium)break;}
const opt={old:null,neu:null,chrome:null,port:'3033',out:null};
for(let i=2;i<process.argv.length;i++){const a=process.argv[i],v=process.argv[++i];if(a==='--old-dir')opt.old=v;else if(a==='--new-dir')opt.neu=v;else if(a==='--chrome')opt.chrome=v;else if(a==='--port')opt.port=v;else if(a==='--out')opt.out=v;else throw Error('Unknown option '+a);}
const server=path.join(path.dirname(fileURLToPath(import.meta.url)),'listen-test-server.mjs');const base=`http://127.0.0.1:${opt.port}/`;
const serve=async dir=>{const p=spawn(process.execPath,[server,dir,opt.port,'none'],{stdio:'ignore'});for(let i=0;i<50;i++){try{await fetch(base+'manifest.webmanifest');return p;}catch{await new Promise(r=>setTimeout(r,100));}}throw Error('server did not start');};
const stop=p=>new Promise(r=>{p.once('exit',r);p.kill();});
const version=dir=>fs.readFileSync(path.join(dir,'app.js'),'utf8').match(/APP_VERSION='([^']+)'/)[1];
const cacheName=dir=>fs.readFileSync(path.join(dir,'sw.js'),'utf8').match(/gfv-room-shell-v\d+/)[0];
const KEY='gfv-listening-room-v1';const results=[];const assert=(c,m)=>{if(!c)throw Error(m);};
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'listen-update-'));
const ctx=await chromium.launchPersistentContext(profile,{headless:true,executablePath:opt.chrome||undefined,args:['--mute-audio']});const page=ctx.pages()[0]||await ctx.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));
let srv;const oldV=version(opt.old),newV=version(opt.neu),oldC=cacheName(opt.old),newC=cacheName(opt.neu);
try{
 srv=await serve(opt.old);
 await page.goto(base,{waitUntil:'networkidle'});await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));await page.reload({waitUntil:'networkidle'});await page.waitForSelector('[data-shuffle-all]');
 assert(await page.evaluate(()=>!!navigator.serviceWorker.controller),'live service worker not controlling');
 const catalog=await page.evaluate(()=>fetch('./catalog.json').then(r=>r.json()));
 // A real listener session on the live app: play a Mooseium song, like two songs, build a playlist through the UI.
 await page.goto(base+'#album/mooseium');await page.waitForSelector('tr[data-track]');const ex=catalog.albums.find(a=>a.id==='mooseium').tracks;
 await page.click(`button[data-play="${ex[2]}"]`);await page.waitForFunction(()=>{const a=document.querySelector('#audio');return !a.paused&&a.currentTime>0.5;},null,{timeout:30000});
 await page.click(`button[data-like="${ex[0]}"]`);await page.click(`button[data-like="${ex[1]}"]`);
 await page.goto(base+'#playlists');await page.fill('#playlist-name','Before station update');await page.press('#playlist-name','Enter');
 await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).playlists.length===1,KEY);
 await page.goto(base+'#album/mooseium');await page.waitForSelector('tr[data-track]');await page.click(`button[data-save="${ex[5]}"]`);await page.click('#save-to-playlist');
 await page.evaluate(()=>document.querySelector('#audio').pause());await page.waitForTimeout(300);
 const before=await page.evaluate(k=>localStorage.getItem(k),KEY);const b=JSON.parse(before);
 const oldCaches=await page.evaluate(()=>caches.keys());assert(oldCaches.includes(oldC),'live cache '+oldC+' missing: '+oldCaches);
 results.push({gate:'live session established ('+oldV+', '+oldC+')',ok:true,detail:{likes:b.likes.length,playlists:b.playlists.length,playlistSongs:b.playlists[0].ids.length,current:b.current}});
 // The candidate goes live on the same origin.
 await stop(srv);srv=await serve(opt.neu);
 await page.goto(base,{waitUntil:'networkidle'});
 // Poll like a returning browser: each navigation triggers an update check of the no-cache sw.js.
 let names=[];for(let i=0;i<60;i++){names=await page.evaluate(async()=>{await (await navigator.serviceWorker.getRegistration())?.update().catch(()=>{});return caches.keys();});if(names.includes(newC)&&!names.includes(oldC))break;await page.waitForTimeout(500);if(i%10===9)await page.reload({waitUntil:'networkidle'});}
 assert(names.includes(newC),'new shell cache never appeared: '+names);
 await page.reload({waitUntil:'networkidle'});await page.waitForSelector('[data-shuffle-all]');
 const sw=await page.evaluate(async()=>({names:await caches.keys(),script:(await navigator.serviceWorker.getRegistration())?.active?.scriptURL,controlled:!!navigator.serviceWorker.controller}));
 assert(sw.names.includes(newC)&&!sw.names.includes(oldC),'caches after update: '+sw.names);assert(sw.controlled,'not controlled after update');
 await page.goto(base+'#library');await page.waitForTimeout(500);const lib=await page.textContent('#content');assert(lib.includes('Player version: '+newV),'Library does not show Player version: '+newV);
 const after=JSON.parse(await page.evaluate(k=>localStorage.getItem(k),KEY));
 assert(JSON.stringify(after.likes)===JSON.stringify(b.likes),'favorites changed');assert(JSON.stringify(after.playlists)===JSON.stringify(b.playlists),'playlists changed');
 assert(after.current===b.current,'current song changed');assert(after.queue.length===b.queue.length,'queue length changed '+b.queue.length+'->'+after.queue.length);
 assert(Object.keys(after).every(k=>k in b),'new saved-state keys: '+Object.keys(after).filter(k=>!(k in b)));
 await page.goto(base+'#likes');await page.waitForTimeout(400);assert(await page.locator('tr[data-track]').count()===2,'liked rows');
 await page.goto(base+'#playlist/'+b.playlists[0].id);await page.waitForSelector(`tr[data-track="${ex[5]}"]`);
 await page.click(`button[data-play="${ex[5]}"]`);await page.waitForFunction(()=>{const a=document.querySelector('#audio');return !a.paused&&a.currentTime>0.5;},null,{timeout:30000});
 results.push({gate:'updated to '+newV+' ('+newC+') keeping favorites, playlist, queue and current song; plays from the saved playlist',ok:true,detail:{caches:sw.names,likes:after.likes.length,playlistSongs:after.playlists[0].ids.length,queue:after.queue.length}});
 assert(errors.length===0,errors.join(' | '));results.push({gate:'no uncaught page errors',ok:true});
}catch(e){results.push({gate:'update flow',ok:false,error:e.message});}
finally{await ctx.close();if(srv)await stop(srv);fs.rmSync(profile,{recursive:true,force:true});}
for(const r of results)console.log((r.ok?'PASS ':'FAIL ')+r.gate+(r.detail?' — '+JSON.stringify(r.detail):'')+(r.error?' — '+r.error:''));
const ok=results.length&&results.every(r=>r.ok);if(opt.out)fs.writeFileSync(opt.out,JSON.stringify({base,from:oldV,to:newV,at:new Date().toISOString(),ok,results},null,1));
console.log(`UPDATE ${ok?'PASS':'FAIL'} ${oldV} -> ${newV}`);if(!ok)process.exitCode=1;
