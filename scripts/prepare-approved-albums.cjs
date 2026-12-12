#!/usr/bin/env node
'use strict';
// Offline, standard-library-only batch importer for artist-approved MP3 masters.
// Dry run: node scripts/prepare-approved-albums.cjs --source "C:\Heavy Moose\Approved Album Tracks"
// Apply:   node scripts/prepare-approved-albums.cjs --source "C:\Heavy Moose\Approved Album Tracks" --apply
// Never touches source files; copies with exclusive-create, verifies hashes, and preserves old media.
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const planFile=path.join(root,'listen/staging/approved-albums-assets.json');
const catalogFile=path.join(root,'listen/catalog.json');
const pinsFile=path.join(root,'listen/media-assets.json');
const audioRoot=path.join(root,'assets/audio/listen');
const limit=25*1024*1024;

function argsParse(args){
 let source=process.platform==='win32'?'C:\\Heavy Moose\\Approved Album Tracks':null;
 let apply=false;
 for(let i=0;i<args.length;i++){
  if(args[i]==='--source'&&args[i+1]){source=args[++i];continue;}
  if(args[i]==='--apply'){apply=true;continue;}
  if(args[i]==='--help'){return {help:true};}
  throw Error('Unknown or incomplete option: '+args[i]);
 }
 if(!source)throw Error('Pass --source with the directory containing your approved albums.');
 return {source:path.resolve(source),apply};
}

function destPath(relative){
 if(typeof relative!=='string'||!/^assets\/audio\/listen\/heavy-moose\/(?:[a-z0-9-]+\/)?[a-z0-9-]+\/[0-9]{2,3}\.mp3$/.test(relative))
  throw Error('Untrusted audio destination: '+relative);
 const dest=path.resolve(root,relative);
 if(!dest.startsWith(audioRoot+path.sep))throw Error('Unsafe destination: '+relative);
 return dest;
}

async function sha256(file){
 return await new Promise((resolve,reject)=>{
  const h=crypto.createHash('sha256');
  const r=fs.createReadStream(file);
  r.on('data',part=>h.update(part));r.on('error',reject);
  r.on('end',()=>resolve(h.digest('hex')));
 });
}

async function visitFiles(folder){
 const stack=[folder], files=[];
 while(stack.length){
  const dir=stack.pop();
  const entries=await fsp.readdir(dir,{withFileTypes:true});
  for(const e of entries){
   const full=path.join(dir,e.name);
   if(e.isSymbolicLink())continue;
   if(e.isDirectory()){
    if(['node_modules','.git','$RECYCLE.BIN','System Volume Information'].includes(e.name))continue;
    stack.push(full);
   }else if(e.isFile()&&/\.mp3$/i.test(e.name)){files.push(full);}
  }
 }
 if(files.length>20000)throw Error('Safety limit: more than 20,000 MP3s found.');
 return files.sort();
}

async function planImport(source){
 if(!fs.existsSync(source)||!(await fsp.stat(source)).isDirectory())throw Error('Source folder does not exist: '+source);
 const pin=JSON.parse(await fsp.readFile(planFile,'utf8'));
 const catalog=JSON.parse(await fsp.readFile(catalogFile,'utf8'));
 const existing=JSON.parse(await fsp.readFile(pinsFile,'utf8'));
 const targetTracks=pin.albums.flatMap(a=>a.tracks);
 if(pin.fileCount!==103||targetTracks.length!==103)throw Error('The expected 103-track approval manifest was not found.');
 const byHash=new Map();
 const files=await visitFiles(source);
 console.log('Reading '+files.length+' local MP3 files, without modifying them.');
 for(const [i,file] of files.entries()){
  const stat=await fsp.stat(file);
  if(stat.size===0)continue;
  const hash=await sha256(file);
  if(!byHash.has(hash))byHash.set(hash,file);
  if((i+1)%30===0)console.log('Hashed '+(i+1)+' / '+files.length+' files');
 }
 const copies=[],resolved=[],missing=[],warnings=[];
 const allCatalogIds=new Set(catalog.tracks.map(t=>t.id));
 const pins=new Map(existing.map(x=>[x.path,x]));
 for(const album of pin.albums){
  const a=catalog.albums.find(x=>x.id===album.id);
  if(!a||a.artistId!=='heavy-moose')throw Error('Catalog album not found or wrong artist: '+album.id);
  if(a.expectedTracks!==album.expectedTracks||album.tracks.length!==a.expectedTracks)
   throw Error('Album count mismatch for '+album.id);
  const albumIds=[];
  for(const t of album.tracks){
   if(!Number.isInteger(t.number)||t.number<1||t.number>album.expectedTracks)
    throw Error('Invalid track number '+album.id+' '+t.number);
   const id=album.id+'-'+String(t.number).padStart(2,'0');
   if(albumIds.includes(id))throw Error('Repeated track ID: '+id);
   albumIds.push(id);
   const dest=destPath(t.relativeTarget),sourceFile=byHash.get(t.sha256);
   const current=fs.existsSync(dest);
   if(t.bytes<=0||t.bytes>limit||!/^[a-f0-9]{64}$/.test(t.sha256))throw Error('Invalid file signature/size: '+id);
   if(current){
    const stat=await fsp.stat(dest),hash=await sha256(dest);
    if(hash!==t.sha256||stat.size!==t.bytes)throw Error('Destination already has a different recording: '+t.relativeTarget);
   }else if(!sourceFile){missing.push(id+' ('+t.title+')');continue;}
   const previously=catalog.tracks.find(x=>x.id===id);
   if(previously && (previously.albumId!==album.id||previously.src!=='./'+t.relativeTarget))
    throw Error('Catalog song ID already belongs to different media: '+id);
   if(!previously&&allCatalogIds.has(id))throw Error('Duplicate song ID: '+id);
   if(!current)copies.push({from:sourceFile,to:dest,rel:t.relativeTarget,sha256:t.sha256,bytes:t.bytes});
   if(pins.has(t.relativeTarget)){
    const previous=pins.get(t.relativeTarget);
    if(previous.sha256!==t.sha256||previous.bytes!==t.bytes)throw Error('Existing media pin disagrees: '+id);
   }else pins.set(t.relativeTarget,{path:t.relativeTarget,bytes:t.bytes,sha256:t.sha256});
   const review=t.reviewFlags.length>0?'provisional':['PUBLISHED_SOURCE_VERIFIED','PUBLISHED_DURATION_VERIFIED','OWNER_CONFIRMED'].includes(t.titleStatus)?'published':'provisional';
   if(review==='provisional')warnings.push({id,reason:t.reviewFlags});
   resolved.push({id,albumId:album.id,artistId:'heavy-moose',title:t.title,src:'./'+t.relativeTarget,
    downloadAllowed:false,metadataStatus:review});
  }
  if(new Set(albumIds).size!==album.expectedTracks)throw Error('Incomplete/duplicate album order: '+album.id);
  if(a.tracks.length && JSON.stringify(a.tracks)!==JSON.stringify(albumIds))
   throw Error('Existing populated album differs from approved order: '+album.id);
 }
 if(missing.length)throw Error('Cannot stage incomplete media: missing '+missing.length+' files: '+missing.join(', '));
 if(resolved.length!==103)throw Error('Expected 103 approved recordings, got '+resolved.length);
 return {catalog,existing,pins:[...pins.values()],copies,resolved,warnings,totalFiles:files.length,source};
}

async function applyImport(plan){
 const saveRoot=path.join(root,'dist','approved-import-backups');
 await fsp.mkdir(saveRoot,{recursive:true});
 const timestamp=new Date().toISOString().replace(/[:.]/g,'-');
 const backupDir=path.join(saveRoot,timestamp);
 await fsp.mkdir(backupDir,{recursive:true});
 await fsp.copyFile(catalogFile,path.join(backupDir,'catalog.json'));
 await fsp.copyFile(pinsFile,path.join(backupDir,'media-assets.json'));
 const created=[];
 try{
  for(const entry of plan.copies){
   await fsp.mkdir(path.dirname(entry.to),{recursive:true});
   await fsp.copyFile(entry.from,entry.to,fs.constants.COPYFILE_EXCL);
   created.push(entry.to);
   if((await fsp.stat(entry.to)).size!==entry.bytes||await sha256(entry.to)!==entry.sha256)
    throw Error('Copied audio checksum mismatch: '+entry.rel);
  }
  for(const album of JSON.parse(await fsp.readFile(planFile,'utf8')).albums){
   const current=plan.catalog.albums.find(a=>a.id===album.id);
   current.tracks=album.tracks.map(t=>album.id+'-'+String(t.number).padStart(2,'0'));
  }
  const ids=new Set(plan.catalog.tracks.map(t=>t.id));
  for(const entry of plan.resolved){
   if(!ids.has(entry.id)){plan.catalog.tracks.push(entry);ids.add(entry.id);continue;}
   // Same id and same pinned media: refresh display metadata (title/status) from the approval manifest.
   const existing=plan.catalog.tracks.find(t=>t.id===entry.id);
   if(existing.src===entry.src){existing.title=entry.title;existing.metadataStatus=entry.metadataStatus;}
  }
  const tmpCatalog=catalogFile+'.tmp',tmpPins=pinsFile+'.tmp';
  await fsp.writeFile(tmpCatalog,JSON.stringify(plan.catalog,null,2)+'\n');
  await fsp.writeFile(tmpPins,JSON.stringify(plan.pins,null,2)+'\n');
  await fsp.rename(tmpPins,pinsFile);
  await fsp.rename(tmpCatalog,catalogFile);
  console.log('Imported '+plan.resolved.length+' songs into the existing seven release entries.');
  console.log('Original recordings were not modified. Pre-import backup: '+backupDir);
 }catch(err){
  for(const item of created){try{await fsp.unlink(item)}catch{}}
  await fsp.copyFile(path.join(backupDir,'catalog.json'),catalogFile);
  await fsp.copyFile(path.join(backupDir,'media-assets.json'),pinsFile);
  throw err;
 }
}

async function main(){
 const opts=argsParse(process.argv.slice(2));
 if(opts.help){console.log('node scripts/prepare-approved-albums.cjs --source PATH [--apply]');return;}
 const plan=await planImport(opts.source);
 const albums=JSON.parse(await fsp.readFile(planFile,'utf8')).albums;
 console.log('Verified '+plan.resolved.length+' tracks / '+albums.length+' existing Heavy Moose albums.');
 console.log('New files to stage: '+plan.copies.length+'. Metadata requiring review: '+plan.warnings.length+'.');
 if(plan.warnings.length)console.log('Review flags: '+plan.warnings.map(x=>x.id).join(', '));
 if(!opts.apply){console.log('DRY RUN ONLY: add --apply to safely copy and update local catalog.');return;}
 await applyImport(plan);
 console.log('Next: run node scripts/hydrate-listen.cjs, then node --test scripts/test-listen.mjs, then node scripts/build-listen.cjs');
 console.log('Publish ONLY the fully hydrated dist/listen folder to the independent heavymoose-listen Pages project.');
}
if(require.main===module)main().catch(e=>{console.error('IMPORT BLOCKED: '+e.message);process.exitCode=1});
module.exports={planImport,applyImport,sha256,destPath,argsParse};
