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
 console.log('VERIFIED: '+catalog.tracks.length+' playable songs in '+catalog.albums.length+' release entries.');
 console.log('VERIFIED: '+pins.length+' checksum-pinned media files; '+(totalAudio/1024**2).toFixed(1)+' MiB catalog audio.');
 console.log('VERIFIED: PWA icons, offline app shell, audio range/no-cache guard and download restrictions.');
 console.log('No deployment was performed.');
}
try{main()}catch(err){console.error('DEPLOYMENT BLOCKED: '+err.message);process.exitCode=1;}
