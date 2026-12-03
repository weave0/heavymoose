// Visual acceptance for the Living Art & Worlds layer: screenshots of every world x mode (desktop and
// mobile), measured frame rate, no drawing while paused / hidden (simulated) / reduced motion, artwork
// aspect preserved, no extra audio streams or large downloads, and queue continuity while switching.
//   node scripts/e2e-listen-worlds.mjs --base <candidate url> [--before <live url>] --chrome <exe> --shots <dir> [--out f]
import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';import {pathToFileURL} from 'node:url';
let chromium;for(const base of [import.meta.url,pathToFileURL(path.join(process.cwd(),'x.js')).href]){for(const name of ['playwright-core','playwright']){try{const m=await import(pathToFileURL(createRequire(base).resolve(name)).href);chromium=m.chromium||m.default?.chromium;if(chromium)break;}catch{}}if(chromium)break;}
const opt={base:null,before:null,chrome:null,shots:null,out:null};
for(let i=2;i<process.argv.length;i++){const a=process.argv[i],v=process.argv[++i];if(a==='--base')opt.base=v;else if(a==='--before')opt.before=v;else if(a==='--chrome')opt.chrome=v;else if(a==='--shots')opt.shots=v;else if(a==='--out')opt.out=v;else throw Error('Unknown option '+a);}
for(const k of ['base','before'])if(opt[k]&&!opt[k].endsWith('/'))opt[k]+='/';fs.mkdirSync(opt.shots,{recursive:true});
const WORLDS=['after-dark','infinite-within','crystal-chamber','midnight-ocean','moose-machine','listening-room'],MODES=['living','nebula','spectrum','artwork'];
const KEY='gfv-listening-room-v1';const results=[];const assert=(c,m)=>{if(!c)throw Error(m);};
async function gate(name,fn){const t0=Date.now();try{const d=await fn();results.push({gate:name,ok:true,ms:Date.now()-t0,detail:d});console.log('PASS '+name+(d?' — '+JSON.stringify(d):''));}catch(e){results.push({gate:name,ok:false,error:e.message});console.error('FAIL '+name+' — '+e.message);}}
const launch={headless:true,executablePath:opt.chrome||undefined,args:['--mute-audio','--autoplay-policy=no-user-gesture-required']};
// Count real frames: drawWorld() opens every frame with ctx.save(); also record media requests.
const INIT=()=>{window.__frames=0;const s=CanvasRenderingContext2D.prototype.save;CanvasRenderingContext2D.prototype.save=function(){if(this.canvas&&this.canvas.id==='viz-canvas')window.__frames++;return s.apply(this,arguments);};
 window.__hide=on=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>on});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>on?'hidden':'visible'});document.dispatchEvent(new Event('visibilitychange'));};};
const frames=async(p,ms)=>{const a=await p.evaluate(()=>window.__frames);await p.waitForTimeout(ms);const b=await p.evaluate(()=>window.__frames);return (b-a)/(ms/1000);};
const playing=p=>p.waitForFunction(()=>{const a=document.querySelector('#audio');return !a.paused&&a.currentTime>0.3;},null,{timeout:30000,polling:200});
async function openPlaying(ctx){const p=await ctx.newPage();await p.addInitScript(INIT);const req=[];p.on('request',r=>req.push({url:r.url(),type:r.resourceType()}));p.on('requestfinished',async r=>{try{const s=await r.sizes();const e=req.find(x=>x.url===r.url()&&x.bytes===undefined);if(e)e.bytes=s.responseBodySize;}catch{}});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(opt.base+'#album/mooseium',{waitUntil:'networkidle'});await p.waitForSelector('tr[data-track]');await p.click('#content [data-start="mooseium"]');await playing(p);
 await p.goto(opt.base+'#visualize');await p.waitForSelector('#viz-stage canvas');await p.waitForFunction(()=>{const i=document.querySelector('#viz-art');return i&&!i.hidden&&i.complete&&i.naturalWidth>0;},null,{timeout:15000});
 return {p,req,errors};}
const shots=[];
async function sweep(label,ctx,full){
 const {p,req,errors}=await openPlaying(ctx);
 const before=await p.evaluate(k=>{const s=JSON.parse(localStorage.getItem(k));return {queue:s.queue,current:s.current,src:document.querySelector('#audio').currentSrc,t:document.querySelector('#audio').currentTime};},KEY);
 for(const w of WORLDS){await p.selectOption('[data-viz-world]',w);for(const m of MODES){await p.click(`[data-viz-mode="${m}"]`);await p.waitForTimeout(450);
  const f=path.join(opt.shots,`${label}-${w}-${m}.png`);if(full)await p.screenshot({path:f});else await p.locator('#viz-stage').screenshot({path:f});shots.push({label,world:w,mode:m,file:path.basename(f)});}}
 const after=await p.evaluate(k=>{const s=JSON.parse(localStorage.getItem(k));const a=document.querySelector('#audio');return {queue:s.queue,current:s.current,src:a.currentSrc,t:a.currentTime,paused:a.paused,audios:document.querySelectorAll('audio').length};},KEY);
 return {p,req,errors,before,after};}
const browser=await chromium.launch(launch);
let desk;
await gate('desktop: 6 worlds x 4 modes captured while playing; queue, song and audio source unchanged; one audio element',async()=>{
 const ctx=await browser.newContext({viewport:{width:1280,height:860}});desk=await sweep('desktop',ctx,false);const {before:b,after:a}=desk;
 assert(JSON.stringify(a.queue)===JSON.stringify(b.queue),'queue changed while switching worlds');assert(a.current===b.current&&a.src===b.src,'song/source changed: '+b.current+' -> '+a.current);
 assert(!a.paused&&a.t>b.t+5,'playback did not continue: '+b.t+' -> '+a.t);assert(a.audios===1,'audio elements '+a.audios);
 return {screens:24,queue:a.queue.length,current:a.current,advancedSeconds:+(a.t-b.t).toFixed(1)};});
await gate('frame rate is capped near 30 FPS while playing (Living art, After Dark)',async()=>{
 const p=desk.p;await p.selectOption('[data-viz-world]','after-dark');await p.click('[data-viz-mode="living"]');await p.waitForTimeout(500);
 const fps=await frames(p,4000);assert(fps>=12&&fps<=31.5,'fps '+fps.toFixed(1));assert(await p.getAttribute('#viz-stage','data-visual-state')==='moving','not moving while playing');return {fps:+fps.toFixed(1)};});
await gate('no drawing while paused',async()=>{
 const p=desk.p;await p.click('[data-viz-transport="play"]');await p.waitForFunction(()=>document.querySelector('#audio').paused);await p.waitForTimeout(300);
 const fps=await frames(p,2500);const st=await p.getAttribute('#viz-stage','data-visual-state');assert(fps===0,'frames while paused: '+fps);assert(st==='still','state '+st);
 await p.click('[data-viz-transport="play"]');await playing(p);return {fpsPaused:fps,state:st};});
await gate('no drawing while the page is hidden (SIMULATED hidden flag; music keeps playing)',async()=>{
 const p=desk.p;await p.evaluate(()=>window.__hide(true));await p.waitForTimeout(300);const fps=await frames(p,2500);const playingStill=await p.evaluate(()=>!document.querySelector('#audio').paused);
 await p.evaluate(()=>window.__hide(false));await p.waitForTimeout(600);const back=await frames(p,1500);
 assert(fps===0,'frames while hidden: '+fps);assert(playingStill,'music stopped when hidden');assert(back>5,'did not resume drawing when visible: '+back);return {fpsHidden:fps,fpsVisibleAgain:+back.toFixed(1),musicPlaying:playingStill};});
await gate('Still art mode is static (no frames) while playing',async()=>{
 const p=desk.p;await p.click('[data-viz-mode="artwork"]');await p.waitForTimeout(300);const fps=await frames(p,2000);await p.click('[data-viz-mode="living"]');assert(fps===0,'frames in Still art '+fps);return {fps};});
await gate('original artwork is undistorted (rendered aspect = file aspect, no cropping fit)',async()=>{
 const p=desk.p;const a=await p.evaluate(()=>{const i=document.querySelector('#viz-art');const r=i.getBoundingClientRect();const cs=getComputedStyle(i);return {nw:i.naturalWidth,nh:i.naturalHeight,w:r.width,h:r.height,fit:cs.objectFit,filter:cs.filter,src:i.getAttribute('src')};});
 const ra=a.nw/a.nh,rr=a.w/a.h;assert(Math.abs(ra-rr)<0.02||a.fit==='contain','aspect '+ra.toFixed(3)+' rendered '+rr.toFixed(3)+' fit '+a.fit);assert(!a.filter||a.filter==='none','filter on artwork: '+a.filter);return a;});
await gate('no extra audio streams and no large downloads during the visual session',async()=>{
 const {req,before}=desk;const audioReq=req.filter(r=>r.type==='media'||/\.mp3(\?|$)/.test(r.url));const srcs=[...new Set(audioReq.map(r=>r.url.split('?')[0]))];
 const isCover=u=>/\/assets\/images\/(listen|releases)\//.test(u);const big=req.filter(r=>r.type!=='media'&&!/\.mp3(\?|$)/.test(r.url)&&!isCover(r.url)&&(r.bytes||0)>200000);const covers=[...new Set(req.filter(r=>isCover(r.url)).map(r=>new URL(r.url).pathname))];const thirdParty=[...new Set(req.map(r=>new URL(r.url).host).filter(h=>h!==new URL(opt.base).host))];
 const visualData=req.filter(r=>r.url.includes('/visual-data/'));
 assert(srcs.length===1&&srcs[0]===before.src.split('?')[0],'audio URLs requested: '+srcs.join(', '));assert(big.length===0,'large non-audio downloads: '+big.map(r=>r.url+' '+r.bytes).join(', '));
 return {preexistingAlbumCoversShown:covers,audioUrls:srcs.length,nonAudioNonCoverBytes:req.filter(r=>r.type!=='media'&&!/\.mp3/.test(r.url)&&!isCover(r.url)).reduce((s,r)=>s+(r.bytes||0),0),visualDataRequests:visualData.length,thirdPartyHosts:thirdParty};});
await gate('mobile (412x915): 6 worlds x 4 modes captured, no sideways scrolling, queue unchanged',async()=>{
 const ctx=await browser.newContext({viewport:{width:412,height:915},deviceScaleFactor:2,isMobile:true,hasTouch:true});const m=await sweep('mobile',ctx,true);
 const ov=await m.p.evaluate(()=>document.scrollingElement.scrollWidth-innerWidth);assert(ov<=1,'horizontal overflow '+ov);
 assert(JSON.stringify(m.after.queue)===JSON.stringify(m.before.queue)&&m.after.current===m.before.current&&!m.after.paused,'queue/playback changed on mobile');
 assert(m.errors.length===0,m.errors.join(' | '));await ctx.close();return {screens:24,overflowPx:ov};});
await gate('reduced motion: static fallback, Motion control disabled, no frames while playing',async()=>{
 const ctx=await browser.newContext({viewport:{width:1280,height:860},reducedMotion:'reduce'});const {p}=await openPlaying(ctx);await p.waitForTimeout(300);
 const fps=await frames(p,2500);const st=await p.getAttribute('#viz-stage','data-visual-state');const btn=await p.evaluate(()=>{const b=document.querySelector('[data-viz-motion]');return {text:b.textContent,disabled:b.disabled};});
 const label=await p.textContent('#viz-source');await p.locator('#viz-stage').screenshot({path:path.join(opt.shots,'desktop-reduced-motion.png')});shots.push({label:'desktop',world:'reduced-motion',mode:'static',file:'desktop-reduced-motion.png'});
 assert(fps===0,'frames with reduced motion '+fps);assert(st==='still','state '+st);assert(btn.disabled&&/Reduced motion/.test(btn.text),'motion button '+JSON.stringify(btn));await ctx.close();return {fps,state:st,button:btn.text,label};});
await gate('color scheme changed: candidate vs live home (computed background, accent and theme-color)',async()=>{
 const read=async(base,label)=>{const ctx=await browser.newContext({viewport:{width:1280,height:860}});const p=await ctx.newPage();await p.goto(base,{waitUntil:'networkidle'});await p.waitForSelector('[data-shuffle-all]');await p.waitForTimeout(500);
  const v=await p.evaluate(()=>{const cs=getComputedStyle(document.documentElement);const b=getComputedStyle(document.body);const btn=document.querySelector('.primary');return {bg:cs.getPropertyValue('--bg').trim(),accent:(cs.getPropertyValue('--accent')||cs.getPropertyValue('--lime')).trim(),bodyBg:b.backgroundColor,primaryBg:btn&&getComputedStyle(btn).backgroundColor,theme:document.querySelector('meta[name=theme-color]')?.content};});
  await p.screenshot({path:path.join(opt.shots,label+'-home-desktop.png')});await ctx.close();
  const mc=await browser.newContext({viewport:{width:412,height:915},deviceScaleFactor:2,isMobile:true,hasTouch:true});const mp=await mc.newPage();await mp.goto(base,{waitUntil:'networkidle'});await mp.waitForSelector('[data-shuffle-all]');await mp.waitForTimeout(500);await mp.screenshot({path:path.join(opt.shots,label+'-home-mobile.png')});await mc.close();
  shots.push({label,world:'home',mode:'desktop',file:label+'-home-desktop.png'},{label,world:'home',mode:'mobile',file:label+'-home-mobile.png'});return v;};
 const cand=await read(opt.base,'candidate');const live=opt.before?await read(opt.before,'live'):null;
 if(live)assert(cand.bg!==live.bg&&cand.theme!==live.theme&&cand.primaryBg!==live.primaryBg,'colors unchanged: '+JSON.stringify({cand,live}));return {candidate:cand,live};});
await gate('no uncaught page errors',async()=>{assert(desk.errors.length===0,desk.errors.join(' | '));return null;});
await browser.close();
const passed=results.filter(r=>r.ok).length;
fs.writeFileSync(path.join(opt.shots,'shots.json'),JSON.stringify(shots,null,1));
if(opt.out)fs.writeFileSync(opt.out,JSON.stringify({base:opt.base,before:opt.before,at:new Date().toISOString(),passed,total:results.length,results,shots:shots.length},null,1));
console.log(`WORLDS ${passed}/${results.length} gates passed against ${opt.base} (${shots.length} screenshots)`);if(passed!==results.length)process.exitCode=1;
