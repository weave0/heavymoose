// Frozen Listening Room release artifacts.
//   node scripts/listen-artifact.cjs freeze <artifactDir>   copy dist/listen + dist/listen-release-manifest.json into a NEW directory
//   node scripts/listen-artifact.cjs record <artifactDir> [commit]  write artifact.json for an existing listen/ + manifest
//   node scripts/listen-artifact.cjs hash   <artifactDir>   recompute and check the tree hash recorded in artifact.json
// Layout: <artifactDir>/listen/ (the exact deploy root, including Git-ignored audio),
//         <artifactDir>/listen-release-manifest.json, <artifactDir>/artifact.json (identity).
// treeHash = sha256 over sorted lines "<relative path>\t<size>\t<sha256>\n" of every file in listen/.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),{execSync}=require('child_process');
const root=path.resolve(__dirname,'..');
function walk(dir,base=dir,out=[]){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())walk(p,base,out);else if(e.isFile())out.push(path.relative(base,p).split(path.sep).join('/'));}return out;}
function tree(dir){
  const files=walk(dir).sort();let bytes=0,audio=0;const h=crypto.createHash('sha256');
  for(const f of files){const b=fs.readFileSync(path.join(dir,f));bytes+=b.length;if(f.endsWith('.mp3'))audio++;h.update(`${f}\t${b.length}\t${crypto.createHash('sha256').update(b).digest('hex')}\n`);}
  return {files:files.length,audio,bytes,treeHash:h.digest('hex')};
}
const [cmd,dirArg]=process.argv.slice(2);if(!cmd||!dirArg)throw Error('usage: listen-artifact.cjs freeze|hash <artifactDir>');
const dir=path.resolve(dirArg);
if(cmd==='freeze'){
  if(fs.existsSync(dir))throw Error('Refusing to overwrite an existing artifact: '+dir);
  const src=path.join(root,'dist','listen'),man=path.join(root,'dist','listen-release-manifest.json');
  if(!fs.existsSync(man))throw Error('dist/listen-release-manifest.json missing: run verify-listen-release first');
  const m=JSON.parse(fs.readFileSync(man,'utf8'));
  fs.mkdirSync(dir,{recursive:true});fs.cpSync(src,path.join(dir,'listen'),{recursive:true});fs.copyFileSync(man,path.join(dir,'listen-release-manifest.json'));
  const t=tree(path.join(dir,'listen'));
  if(t.files!==m.files.length)throw Error(`artifact has ${t.files} files, manifest lists ${m.files.length}`);
  let commit=null,dirty=null;try{commit=execSync('git rev-parse HEAD',{cwd:root}).toString().trim();dirty=execSync('git status --porcelain --untracked-files=no',{cwd:root}).toString().trim().length>0;}catch{}
  const id={format:'heavymoose-listen-artifact',version:1,frozenAt:new Date().toISOString(),releaseId:m.releaseId,tracks:m.audio.length,...t,commit,trackedChangesAtFreeze:dirty};
  fs.writeFileSync(path.join(dir,'artifact.json'),JSON.stringify(id,null,2)+'\n');
  console.log(JSON.stringify(id,null,2));
}else if(cmd==='record'){
  // Identify an existing artifact directory (e.g. the frozen rollback copy) without changing its listen/ files.
  if(fs.existsSync(path.join(dir,'artifact.json')))throw Error('artifact.json already exists in '+dir);
  const m=JSON.parse(fs.readFileSync(path.join(dir,'listen-release-manifest.json'),'utf8'));const t=tree(path.join(dir,'listen'));
  if(t.files!==m.files.length)throw Error(`artifact has ${t.files} files, manifest lists ${m.files.length}`);
  const id={format:'heavymoose-listen-artifact',version:1,frozenAt:new Date().toISOString(),releaseId:m.releaseId,tracks:m.audio.length,...t,commit:process.argv[4]||null,recordedExisting:true};
  fs.writeFileSync(path.join(dir,'artifact.json'),JSON.stringify(id,null,2)+'\n');console.log(JSON.stringify(id,null,2));
}else if(cmd==='hash'){
  const id=JSON.parse(fs.readFileSync(path.join(dir,'artifact.json'),'utf8'));const t=tree(path.join(dir,'listen'));
  const m=JSON.parse(fs.readFileSync(path.join(dir,'listen-release-manifest.json'),'utf8'));
  const ok=t.treeHash===id.treeHash&&t.files===id.files&&m.releaseId===id.releaseId;
  console.log(JSON.stringify({ok,recorded:id.treeHash,actual:t.treeHash,files:t.files,audio:t.audio,releaseId:m.releaseId},null,2));
  if(!ok){console.error('ARTIFACT CHANGED since it was frozen.');process.exitCode=1;}
}else throw Error('unknown command '+cmd);
