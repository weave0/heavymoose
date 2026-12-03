// Frozen Listening Room release artifacts.
//   node scripts/listen-artifact.cjs freeze <artifactDir>   copy dist/listen + dist/listen-release-manifest.json into a NEW directory
//   node scripts/listen-artifact.cjs record <artifactDir> [commit]  write artifact.json for an existing listen/ + manifest
//   node scripts/listen-artifact.cjs hash   <artifactDir>   recompute the tree hash recorded in artifact.json AND reconcile the
//                                                            release manifest with the payload (release id, every entry's
//                                                            path/length/SHA-256, no missing or extra files, catalog audio)
// Layout: <artifactDir>/listen/ (the exact deploy root, including Git-ignored audio),
//         <artifactDir>/listen-release-manifest.json, <artifactDir>/artifact.json (identity).
// treeHash = sha256 over sorted lines "<relative path>\t<size>\t<sha256>\n" of every file in listen/.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),{execSync}=require('child_process');
const root=path.resolve(__dirname,'..');
function walk(dir,base=dir,out=[]){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())walk(p,base,out);else if(e.isFile())out.push(path.relative(base,p).split(path.sep).join('/'));}return out;}
function tree(dir,entries=null){
  const files=walk(dir).sort();let bytes=0,audio=0;const h=crypto.createHash('sha256');
  for(const f of files){const b=fs.readFileSync(path.join(dir,f));const sha=crypto.createHash('sha256').update(b).digest('hex');bytes+=b.length;if(f.endsWith('.mp3'))audio++;h.update(`${f}\t${b.length}\t${sha}\n`);if(entries)entries.set(f,{bytes:b.length,sha256:sha});}
  return {files:files.length,audio,bytes,treeHash:h.digest('hex')};
}
// Bind the external release manifest to the payload. The tree hash alone only proves that listen/ is
// unchanged; it says nothing about whether listen-release-manifest.json (which the deployment verifier
// trusts) still describes those bytes. Recompute the manifest's release id from its own file list (the
// formula verify-listen-release.cjs uses) and reconcile every declared entry with the payload.
function bindManifest(dir,m,payload){
  const problems=[];
  if(!m||!Array.isArray(m.files)||!Array.isArray(m.audio))return ['manifest has no files/audio lists'];
  const recomputed=crypto.createHash('sha256').update(JSON.stringify(m.files)).digest('hex');
  if(recomputed!==m.releaseId)problems.push(`releaseId ${String(m.releaseId).slice(0,16)} does not match its own file list (recomputed ${recomputed.slice(0,16)})`);
  const declared=new Map();
  for(const f of m.files){
    if(!f||typeof f.path!=='string'){problems.push('manifest entry without a path');continue;}
    if(declared.has(f.path)){problems.push('duplicate manifest entry '+f.path);continue;}
    declared.set(f.path,f);const p=payload.get(f.path);
    if(!p)problems.push('missing from payload: '+f.path);
    else{if(p.bytes!==f.bytes)problems.push(`length differs: ${f.path} payload ${p.bytes} manifest ${f.bytes}`);if(p.sha256!==f.sha256)problems.push('sha256 differs: '+f.path);}
  }
  for(const p of payload.keys())if(!declared.has(p))problems.push('not in manifest: '+p);
  const audioPaths=new Set();
  for(const a of m.audio){const f=declared.get(a.path);audioPaths.add(a.path);if(!f)problems.push('audio entry not in file list: '+a.path);else if(f.bytes!==a.bytes||f.sha256!==a.sha256)problems.push('audio entry disagrees with file list: '+a.path);}
  if(m.tracks!==m.audio.length)problems.push(`manifest tracks ${m.tracks} != audio entries ${m.audio.length}`);
  try{const c=JSON.parse(fs.readFileSync(path.join(dir,'listen','catalog.json'),'utf8'));
    if(c.tracks.length!==m.audio.length)problems.push(`catalog has ${c.tracks.length} tracks, manifest ${m.audio.length} audio files`);
    for(const t of c.tracks){const p=String(t.src||'').replace(/^\.\//,'');if(!audioPaths.has(p))problems.push('catalog track without manifest audio: '+t.id);}
  }catch(e){problems.push('catalog.json unreadable: '+e.message);}
  return problems;
}
function requireBound(dir,m,payload){const p=bindManifest(dir,m,payload);if(p.length){console.error('MANIFEST DOES NOT MATCH PAYLOAD:\n - '+p.slice(0,20).join('\n - ')+(p.length>20?`\n ... ${p.length-20} more`:''));}return p;}
const [cmd,dirArg]=process.argv.slice(2);if(!cmd||!dirArg)throw Error('usage: listen-artifact.cjs freeze|hash <artifactDir>');
const dir=path.resolve(dirArg);
if(cmd==='freeze'){
  if(fs.existsSync(dir))throw Error('Refusing to overwrite an existing artifact: '+dir);
  const src=path.join(root,'dist','listen'),man=path.join(root,'dist','listen-release-manifest.json');
  if(!fs.existsSync(man))throw Error('dist/listen-release-manifest.json missing: run verify-listen-release first');
  const m=JSON.parse(fs.readFileSync(man,'utf8'));
  fs.mkdirSync(dir,{recursive:true});fs.cpSync(src,path.join(dir,'listen'),{recursive:true});fs.copyFileSync(man,path.join(dir,'listen-release-manifest.json'));
  const payload=new Map();const t=tree(path.join(dir,'listen'),payload);
  if(t.files!==m.files.length)throw Error(`artifact has ${t.files} files, manifest lists ${m.files.length}`);
  if(requireBound(dir,m,payload).length)throw Error('Frozen copy does not match its release manifest; delete '+dir+' and rebuild.');
  let commit=null,dirty=null;try{commit=execSync('git rev-parse HEAD',{cwd:root}).toString().trim();dirty=execSync('git status --porcelain --untracked-files=no',{cwd:root}).toString().trim().length>0;}catch{}
  const id={format:'heavymoose-listen-artifact',version:1,frozenAt:new Date().toISOString(),releaseId:m.releaseId,tracks:m.audio.length,...t,commit,trackedChangesAtFreeze:dirty};
  fs.writeFileSync(path.join(dir,'artifact.json'),JSON.stringify(id,null,2)+'\n');
  console.log(JSON.stringify(id,null,2));
}else if(cmd==='record'){
  // Identify an existing artifact directory (e.g. the frozen rollback copy) without changing its listen/ files.
  if(fs.existsSync(path.join(dir,'artifact.json')))throw Error('artifact.json already exists in '+dir);
  const m=JSON.parse(fs.readFileSync(path.join(dir,'listen-release-manifest.json'),'utf8'));const payload=new Map();const t=tree(path.join(dir,'listen'),payload);
  if(t.files!==m.files.length)throw Error(`artifact has ${t.files} files, manifest lists ${m.files.length}`);
  if(requireBound(dir,m,payload).length)throw Error('Existing directory does not match its release manifest: '+dir);
  const id={format:'heavymoose-listen-artifact',version:1,frozenAt:new Date().toISOString(),releaseId:m.releaseId,tracks:m.audio.length,...t,commit:process.argv[4]||null,recordedExisting:true};
  fs.writeFileSync(path.join(dir,'artifact.json'),JSON.stringify(id,null,2)+'\n');console.log(JSON.stringify(id,null,2));
}else if(cmd==='hash'){
  const id=JSON.parse(fs.readFileSync(path.join(dir,'artifact.json'),'utf8'));const payload=new Map();const t=tree(path.join(dir,'listen'),payload);
  const m=JSON.parse(fs.readFileSync(path.join(dir,'listen-release-manifest.json'),'utf8'));
  const problems=requireBound(dir,m,payload);
  const treeOk=t.treeHash===id.treeHash&&t.files===id.files&&m.releaseId===id.releaseId;
  const ok=treeOk&&problems.length===0;
  console.log(JSON.stringify({ok,recorded:id.treeHash,actual:t.treeHash,files:t.files,audio:t.audio,releaseId:m.releaseId,manifestBound:problems.length===0,manifestProblems:problems.length},null,2));
  if(!treeOk)console.error('ARTIFACT CHANGED since it was frozen.');
  if(!ok)process.exitCode=1;
}else throw Error('unknown command '+cmd);
