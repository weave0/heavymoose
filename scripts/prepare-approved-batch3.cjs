#!/usr/bin/env node
'use strict';
// Stage only reviewed batch 3 albums. Never publish; default is read-only.
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path');
const {sha256,destPath}=require('./prepare-approved-albums.cjs');
const root=path.resolve(__dirname,'..');
const catalogFile=path.join(root,'listen/catalog.json'),pinsFile=path.join(root,'listen/media-assets.json');
const auditFile=path.join(root,'listen/staging/approved-batch3-audit.json');
const releaseFile=path.join(root,'listen/staging/approved-batch3-release.json');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const goodStatus=new Set(['PUBLISHED_SOURCE_VERIFIED','PUBLISHED_DURATION_VERIFIED','OWNER_CONFIRMED']);
const limit=25*1024*1024;
function argsParse(argv){
 let source=process.platform==='win32'?'C:\\Heavy Moose\\Approved Album Tracks':null,apply=false,albums=null;
 for(let i=0;i<argv.length;i++){
  if(argv[i]==='--source'&&argv[i+1])source=argv[++i];
  else if(argv[i]==='--albums'&&argv[i+1])albums=argv[++i].split(',').map(s=>s.trim());
  else if(argv[i]==='--apply')apply=true;
  else throw Error('Unknown or incomplete argument: '+argv[i]);
 }
 if(!source)throw Error('Pass --source PATH to the approved extracted albums.');
 return {source:path.resolve(source),apply,albums};
}
function validatePlan(audit,release,catalog,pins,requested){
 if(audit.batch!==3||audit.fileCount!==50||audit.uniqueFileCount!==49||release.batch!==3)throw Error('Wrong batch manifest');
 if(catalog.tracks.length<128||pins.length<112)throw Error('Missing previously published 128-track baseline');
 const original=new Map(audit.albums.map(a=>[a.id,a]));
 const available=new Map(release.albums.map(a=>[a.id,a]));
 const selected=requested||[...available.keys()];
 if(!selected.length||new Set(selected).size!==selected.length)throw Error('Empty or repeated album selection');
 const segment=release.pathSegment===undefined?'':release.pathSegment;
 if(segment!==''&&!/^[a-z0-9][a-z0-9-]{0,31}$/.test(segment))throw Error('Invalid pathSegment');
 const prefix='assets/audio/listen/heavy-moose/'+(segment?segment+'/':'');
 const tracks=[],seen=new Set(),existingIds=new Map(catalog.tracks.map(t=>[t.id,t]));
 const pinByPath=new Map(pins.map(p=>[p.path,p]));
 const pinByHash=new Map(pins.map(p=>[p.sha256,p.path]));
 for(const id of selected){
  const a=available.get(id),orig=original.get(id),entry=catalog.albums.find(x=>x.id===id);
  if(!a||!orig||!entry||a.status!=='READY_FOR_LOCAL_VERIFICATION')throw Error('Album unavailable or held: '+id);
  if(entry.artistId!=='heavy-moose'||entry.expectedTracks!==orig.expectedTracks||a.tracks.length!==orig.expectedTracks)throw Error('Album count/identity mismatch: '+id);
  const order=[];
  for(let i=0;i<a.tracks.length;i++){
   const t=a.tracks[i],n=i+1,num=String(n).padStart(2,'0'),tid=id+'-'+num;
   const expected=prefix+id+'/'+num+'.mp3';
   if(t.number!==n||t.relativeTarget!==expected||!t.title||!goodStatus.has(t.titleStatus)||!Array.isArray(t.reviewFlags)||t.reviewFlags.length||t.decodeOk!==true)throw Error('Unresolved title/order/audio approval: '+tid);
   if(!/^[a-f0-9]{64}$/.test(t.sha256)||!Number.isInteger(t.bytes)||t.bytes<=0||t.bytes>limit)throw Error('Invalid asset pin: '+tid);
   const old=orig.tracks.find(x=>x.number===n);
   if(!old||old.sha256!==t.sha256||old.bytes!==t.bytes){
    if(!t.replacementApproval||!t.replacementApproval.evidence||!t.replacementApproval.approvedByOwner)throw Error('Changed source needs documented owner approval: '+tid);
   }
   if(seen.has(t.sha256))throw Error('Duplicate audio in selected batch: '+tid);
   seen.add(t.sha256);
   const existing=existingIds.get(tid),oldPin=pinByPath.get(expected),otherPath=pinByHash.get(t.sha256);
   if(existing&&(existing.src!=='./'+expected||existing.albumId!==id||existing.title!==t.title||existing.downloadAllowed!==false))throw Error('Existing track conflicts: '+tid);
   if(existing&&(!oldPin||oldPin.sha256!==t.sha256||oldPin.bytes!==t.bytes))throw Error('Existing track does not have matching media pin: '+tid);
   if(oldPin&&(oldPin.sha256!==t.sha256||oldPin.bytes!==t.bytes))throw Error('Existing media pin conflicts: '+tid);
   if(otherPath&&otherPath!==expected)throw Error('Duplicate of existing pinned recording: '+tid);
   if(catalog.tracks.some(x=>x.src==='./'+expected&&x.id!==tid))throw Error('Existing catalog source collision: '+tid);
   order.push(tid);tracks.push({...t,id:tid,albumId:id,existing:!!existing});
  }
  if(entry.tracks.length&&JSON.stringify(entry.tracks)!==JSON.stringify(order))throw Error('Album already populated differently: '+id);
 }
 return {selected,tracks};
}
async function scan(folder){
 const found=new Map(),stack=[folder];let count=0;
 while(stack.length){const dir=stack.pop();for(const e of await fsp.readdir(dir,{withFileTypes:true})){
  const p=path.join(dir,e.name);if(e.isSymbolicLink())continue;
  if(e.isDirectory()){if(!['.git','node_modules','$RECYCLE.BIN','System Volume Information'].includes(e.name))stack.push(p);}
  else if(e.isFile()&&/\.mp3$/i.test(e.name)){if(++count>20000)throw Error('Source scan exceeds 20,000 MP3s');const h=await sha256(p);if(!found.has(h))found.set(h,p);}
 }}
 return found;
}
async function main(){
 const opts=argsParse(process.argv.slice(2));
 const catalog=read(catalogFile),pins=read(pinsFile);
 const plan=validatePlan(read(auditFile),read(releaseFile),catalog,pins,opts.albums);
 const sources=await scan(opts.source),copies=[];
 for(const t of plan.tracks){
  const to=destPath(t.relativeTarget),exists=fs.existsSync(to),from=exists?to:sources.get(t.sha256);
  if(!from||(await fsp.stat(from)).size!==t.bytes||await sha256(from)!==t.sha256)throw Error('Missing or mismatched approved MP3: '+t.id);
  if(!exists)copies.push({from,to,t});
 }
 const additions=plan.tracks.filter(t=>!t.existing);
 console.log('Verified '+plan.tracks.length+' reviewed recordings across '+plan.selected.join(', ')+'.');
 console.log('Expected release: '+(catalog.tracks.length+additions.length)+' tracks ('+additions.length+' new).');
 if(!opts.apply){console.log('Read-only audit; nothing changed.');return;}
 const backup=path.join(root,'dist','batch3-backups',new Date().toISOString().replace(/[:.]/g,'-'));
 await fsp.mkdir(backup,{recursive:true});
 await fsp.copyFile(catalogFile,path.join(backup,'catalog.json'));await fsp.copyFile(pinsFile,path.join(backup,'media-assets.json'));
 const created=[];
 try{
  for(const {from,to,t} of copies){await fsp.mkdir(path.dirname(to),{recursive:true});await fsp.copyFile(from,to,fs.constants.COPYFILE_EXCL);created.push(to);if(await sha256(to)!==t.sha256)throw Error('Copy hash mismatch '+t.id);}
  for(const t of additions)catalog.tracks.push({id:t.id,albumId:t.albumId,artistId:'heavy-moose',title:t.title,src:'./'+t.relativeTarget,downloadAllowed:false,metadataStatus:'published'});
  for(const t of plan.tracks)if(!pins.some(p=>p.path===t.relativeTarget))pins.push({path:t.relativeTarget,bytes:t.bytes,sha256:t.sha256});
  for(const id of plan.selected)catalog.albums.find(a=>a.id===id).tracks=plan.tracks.filter(t=>t.albumId===id).map(t=>t.id);
  await fsp.writeFile(catalogFile+'.tmp',JSON.stringify(catalog,null,2)+'\n');
  await fsp.writeFile(pinsFile+'.tmp',JSON.stringify(pins,null,2)+'\n');
  await fsp.rename(pinsFile+'.tmp',pinsFile);await fsp.rename(catalogFile+'.tmp',catalogFile);
 }catch(err){
  for(const p of created)await fsp.unlink(p).catch(()=>{});
  await fsp.copyFile(path.join(backup,'catalog.json'),catalogFile);await fsp.copyFile(path.join(backup,'media-assets.json'),pinsFile);
  throw err;
 }
 console.log('Staged only; no publishing. Hydrate existing audio, run tests, build, verify every asset including duplicate checks, then preview before production.');
}
if(require.main===module)main().catch(e=>{console.error('BATCH 3 BLOCKED: '+e.message);process.exitCode=1});
module.exports={validatePlan,argsParse};
