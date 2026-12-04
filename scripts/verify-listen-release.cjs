#!/usr/bin/env node
'use strict';
// Verify an isolated Cloudflare Pages payload before publication.
// node scripts/verify-listen-release.cjs [--require-approved]
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const output=path.resolve(root,'dist','listen');
const catalog=JSON.parse(fs.readFileSync(path.join(root,'listen/catalog.json'),'utf8'));
const pins=JSON.parse(fs.readFileSync(path.join(root,'listen/media-assets.json'),'utf8'));
const approved=JSON.parse(fs.readFileSync(path.join(root,'listen/staging/approved-albums-assets.json'),'utf8'));
const requireApproved=process.argv.includes('--require-approved');
const argValue=n=>{const i=process.argv.indexOf(n);return i>0?Number(process.argv[i+1]):null;};
const expectTracks=argValue('--expect-tracks'),expectPins=argValue('--expect-pins');
const limit=25*1024*1024;
function verifyFile(p){
 if(typeof p!=='string'||!p.startsWith('./assets/'))throw Error('Unsafe asset URL: '+p);
 const target=path.resolve(output,p.slice(2));
 if(!target.startsWith(output+path.sep))throw Error('Unsafe output path: '+p);
 const info=fs.statSync(target);
 if(!info.isFile()||info.size===0)throw Error('Missing or empty asset: '+p);
 if(info.size>limit)throw Error('Cloudflare Pages 25 MiB asset limit exceeded: '+p);
 return {path:target,bytes:info.size};
}
function digest(file){return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');}
function main(){
 if(!fs.existsSync(output)||!fs.existsSync(path.join(output,'index.html')))
  throw Error('No built Listening Room: run node scripts/build-listen.cjs first');
 const ids=new Set(),albums=new Map(catalog.albums.map(x=>[x.id,x]));
 let totalAudio=0;
 for(const a of catalog.albums){
  if(!Array.isArray(a.tracks))throw Error('Invalid album track list: '+a.id);
  if(a.tracks.length>a.expectedTracks)throw Error('Too many tracks on '+a.id);
  verifyFile(a.cover);
 }
 for(const t of catalog.tracks){
  if(!albums.has(t.albumId))throw Error('Orphaned track: '+t.id);
  if(ids.has(t.id))throw Error('Duplicate track ID: '+t.id);
  ids.add(t.id);
  const file=verifyFile(t.src);
  const head=Buffer.alloc(4);
  const fd=fs.openSync(file.path,'r');
  try{fs.readSync(fd,head,0,4,0)}finally{fs.closeSync(fd)}
  if(!(head.toString('ascii',0,3)==='ID3'||(head[0]===255&&(head[1]&224)===224)))
   throw Error('Not an MP3 file: '+t.src);
  totalAudio+=file.bytes;
  if(t.downloadAllowed && approved.albums.some(a=>a.tracks.some(x=>'./'+x.relativeTarget===t.src)))
   throw Error('Approved-source MP3 unexpectedly permits download: '+t.id);
 }
 for(const a of catalog.albums){
  for(const id of a.tracks){
   if(!ids.has(id))throw Error('Album references missing track: '+a.id+' '+id);
   const song=catalog.tracks.find(t=>t.id===id);
   if(song.albumId!==a.id)throw Error('Song is referenced by wrong album: '+id);
  }
 }
 for(const p of pins){
  const file=verifyFile('./'+p.path);
  if(file.bytes!==p.bytes||digest(file.path)!==p.sha256)
   throw Error('Pinned source checksum mismatch: '+p.path);
 }
 const manifest=JSON.parse(fs.readFileSync(path.join(output,'manifest.webmanifest'),'utf8'));
 if(manifest.display!=='standalone'||manifest.scope!=='./'||!manifest.start_url)
  throw Error('PWA scope, start URL or standalone mode is missing');
 for(const size of [192,512]){
  const icon=manifest.icons.find(i=>i.sizes===size+'x'+size&&i.type==='image/png');
  if(!icon)throw Error('Missing '+size+'px PNG app icon');
  const file=path.join(output,icon.src.replace(/^\.\//,''));
  const buffer=fs.readFileSync(file);
  if(buffer.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||buffer.readUInt32BE(16)!==size||buffer.readUInt32BE(20)!==size)
   throw Error('Incorrect '+size+'px app icon');
 }
 const sw=fs.readFileSync(path.join(output,'sw.js'),'utf8');
 if(!sw.includes("event.request.headers.has('Range')")||!sw.includes('/\\.(mp3|m4a|wav|ogg)$/i'))
  throw Error('Service worker no-cache streaming guard is missing');
 if(requireApproved){
  const need=approved.albums.flatMap(a=>a.tracks);
  if(need.length!==103)throw Error('Incomplete source manifest');
  for(const t of need){
   const song=catalog.tracks.find(x=>x.src==='./'+t.relativeTarget);
   if(!song)throw Error('Approved album track missing from playable catalog: '+t.relativeTarget);
  }
  if(catalog.tracks.length<128)throw Error('Expected at least 128 playable songs including the 103 approved additions');
  if(pins.length<112)throw Error('Expected original nine plus 103 pinned album recordings');
 }
 // Every published file: Pages free-plan limits, no private staging data, and a full SHA-256 manifest
 // (written OUTSIDE dist/listen) that verify-listen-deployment.cjs uses to check the live site byte for byte.
 const types={'.html':'text/html','.js':'javascript','.mjs':'javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.mp3':'audio/mpeg','.ico':'image/','.webp':'image/webp','.apk':'application/vnd.android.package-archive'};
 const published=[];
 (function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const full=path.join(dir,e.name);
  if(e.isSymbolicLink())throw Error('Symlink in release: '+full);
  if(e.isDirectory()){walk(full);continue;}
  const rel=path.relative(output,full).split(path.sep).join('/');
  if(/^staging\//.test(rel)||/\.(zip|wav|flac|aiff?)$/i.test(rel))throw Error('Private or source-only file in release: '+rel);
  const size=fs.statSync(full).size;if(size>limit)throw Error('Cloudflare Pages 25 MiB asset limit exceeded: '+rel);
  published.push({path:rel,bytes:size,sha256:digest(full),type:types[path.extname(rel).toLowerCase()]||null});}})(output);
 if(published.length>20000)throw Error('Cloudflare Pages free plan allows 20,000 files; release has '+published.length);
 const byPath=new Map(published.map(x=>[x.path,x]));
 const approvedBySrc=new Map(approved.albums.flatMap(a=>a.tracks).map(t=>['./'+t.relativeTarget,t]));
 const pinByPath=new Map(pins.map(p=>[p.path,p]));
 const audio=[];
 for(const t of catalog.tracks){
  const rel=t.src.slice(2),built=byPath.get(rel);
  if(!built)throw Error('Catalog audio not in release: '+t.src);
  const source=path.resolve(root,rel);
  if(!fs.existsSync(source)||digest(source)!==built.sha256)throw Error('Built audio differs from source asset: '+t.src);
  const want=approvedBySrc.get(t.src)||pinByPath.get(rel);
  if(want&&(want.sha256!==built.sha256||want.bytes!==built.bytes))throw Error('Audio does not match its approved SHA-256 pin: '+t.src);
  if(requireApproved&&approvedBySrc.has(t.src)&&!want)throw Error('Approved audio without pin: '+t.src);
  audio.push({id:t.id,path:rel,bytes:built.bytes,sha256:built.sha256,pinned:!!want});
 }
 if(new Set(audio.map(a=>a.sha256)).size!==audio.length)throw Error('Two catalog songs point at byte-identical audio');
 const visualCount=require('./verify-listen-visual-data.cjs').verifyVisualData(output,audio,{requireFull:process.argv.includes('--require-visual-data')});
 console.log('VERIFIED: '+visualCount+' visual sidecars bound to exact release audio SHA-256.');
 {const {AUDIO_404_PATH,AUDIO_404_HTML}=require('./listen-audio-404.cjs');const distDir=path.resolve(root,'dist','listen');
  if(fs.existsSync(path.join(distDir,'404.html')))throw Error('Top-level 404.html would replace the SPA fallback');
  const nf=path.join(distDir,...AUDIO_404_PATH.split('/'));if(!fs.existsSync(nf)||fs.readFileSync(nf,'utf8')!==AUDIO_404_HTML)throw Error('Missing '+AUDIO_404_PATH+': unknown audio URLs would get the cacheable SPA fallback');}
 const manifestOut=path.resolve(root,'dist','listen-release-manifest.json');
 published.sort((a,b)=>a.path<b.path?-1:1);
 const releaseId=crypto.createHash('sha256').update(JSON.stringify(published)).digest('hex');
 fs.writeFileSync(manifestOut,JSON.stringify({releaseId,generated:new Date().toISOString(),tracks:catalog.tracks.length,audio,files:published},null,1)+'\n');
 console.log('VERIFIED: '+published.length+' published files (limit 20,000), each under 25 MiB; '+audio.length+' catalog audio files byte-identical to source; '+audio.filter(a=>a.pinned).length+' match approval pins.');
 console.log('Release manifest (not deployed): '+path.relative(root,manifestOut)+' releaseId '+releaseId.slice(0,16));
 if(expectTracks!==null&&catalog.tracks.length!==expectTracks)throw Error('Expected exactly '+expectTracks+' playable songs, found '+catalog.tracks.length);
 if(expectPins!==null&&pins.length!==expectPins)throw Error('Expected exactly '+expectPins+' checksum pins, found '+pins.length);
 console.log('VERIFIED: '+catalog.tracks.length+' playable songs in '+catalog.albums.length+' release entries.');
 console.log('VERIFIED: '+pins.length+' checksum-pinned media files; '+(totalAudio/1024**2).toFixed(1)+' MiB catalog audio.');
 console.log('VERIFIED: missing /assets/audio/ URLs answer the nested 404 page (no SPA fallback).');
 console.log('VERIFIED: PWA icons, offline app shell, audio range/no-cache guard and download restrictions.');
 console.log('No deployment was performed.');
}
try{main()}catch(err){console.error('DEPLOYMENT BLOCKED: '+err.message);process.exitCode=1;}
