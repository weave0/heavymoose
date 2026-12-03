// Frozen-artifact integrity (audit finding B): `listen-artifact.cjs hash` must bind the external release
// manifest to the payload, not only re-hash listen/. Each case builds a small synthetic artifact, records
// it, applies one change and expects the hash command to fail (exit != 0).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import crypto from 'node:crypto';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const tool=path.join(path.dirname(fileURLToPath(import.meta.url)),'listen-artifact.cjs');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function manifestFor(dir){
  const files=[];const walk=(d,base='')=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const rel=base?base+'/'+e.name:e.name;if(e.isDirectory())walk(path.join(d,e.name),rel);else{const b=fs.readFileSync(path.join(d,e.name));files.push({path:rel,bytes:b.length,sha256:sha(b),type:null});}}};
  walk(path.join(dir,'listen'));files.sort((a,b)=>a.path<b.path?-1:1);
  const audio=files.filter(f=>f.path.endsWith('.mp3')).map(f=>({id:'t-'+path.basename(f.path,'.mp3'),path:f.path,bytes:f.bytes,sha256:f.sha256,pinned:false}));
  return {releaseId:sha(JSON.stringify(files)),generated:'2026-12-02T00:00:00.000Z',tracks:audio.length,audio,files};
}
function makeArtifact(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hm-artifact-'));const l=path.join(dir,'listen');
  fs.mkdirSync(path.join(l,'assets','audio'),{recursive:true});
  fs.writeFileSync(path.join(l,'index.html'),'<!doctype html><title>t</title>');
  fs.writeFileSync(path.join(l,'assets','audio','a.mp3'),Buffer.from('ID3 synthetic audio a'));
  fs.writeFileSync(path.join(l,'assets','audio','b.mp3'),Buffer.from('ID3 synthetic audio b'));
  fs.writeFileSync(path.join(l,'catalog.json'),JSON.stringify({tracks:[{id:'t-a',src:'./assets/audio/a.mp3'},{id:'t-b',src:'./assets/audio/b.mp3'}]}));
  fs.writeFileSync(path.join(dir,'listen-release-manifest.json'),JSON.stringify(manifestFor(dir),null,1));
  const r=spawnSync(process.execPath,[tool,'record',dir,'test'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
  return dir;
}
const hash=dir=>spawnSync(process.execPath,[tool,'hash',dir],{encoding:'utf8'});
const editManifest=(dir,fn)=>{const p=path.join(dir,'listen-release-manifest.json');const m=JSON.parse(fs.readFileSync(p,'utf8'));fn(m);fs.writeFileSync(p,JSON.stringify(m,null,1));};
const editArtifactJson=(dir,fn)=>{const p=path.join(dir,'artifact.json');const m=JSON.parse(fs.readFileSync(p,'utf8'));fn(m);fs.writeFileSync(p,JSON.stringify(m,null,2));};

test('unchanged artifact passes and reports the manifest as bound',()=>{const d=makeArtifact();const r=hash(d);assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(r.stdout).manifestBound,true);});
test('a manifest entry SHA changed while releaseId and payload stay fixed is rejected (the reproduced gap)',()=>{
  const d=makeArtifact();editManifest(d,m=>{m.files[0].sha256='0'.repeat(64);});const r=hash(d);assert.notEqual(r.status,0,'hash accepted a tampered manifest:\n'+r.stdout);});
test('a manifest entry changed AND releaseId recomputed is still rejected (payload disagrees)',()=>{
  const d=makeArtifact();let id;editManifest(d,m=>{m.files[0].sha256='1'.repeat(64);m.releaseId=sha(JSON.stringify(m.files));id=m.releaseId;});editArtifactJson(d,a=>{a.releaseId=id;});
  const r=hash(d);assert.notEqual(r.status,0);assert.match(r.stderr,/sha256 differs/);});
test('a changed declared length is rejected',()=>{const d=makeArtifact();let id;editManifest(d,m=>{m.files[1].bytes+=1;m.releaseId=sha(JSON.stringify(m.files));id=m.releaseId;});editArtifactJson(d,a=>{a.releaseId=id;});
  const r=hash(d);assert.notEqual(r.status,0);assert.match(r.stderr,/length differs/);});
test('a manifest entry with no payload file is rejected',()=>{const d=makeArtifact();let id;editManifest(d,m=>{m.files.push({path:'ghost.js',bytes:1,sha256:'2'.repeat(64),type:null});m.releaseId=sha(JSON.stringify(m.files));id=m.releaseId;});editArtifactJson(d,a=>{a.releaseId=id;});
  const r=hash(d);assert.notEqual(r.status,0);assert.match(r.stderr,/missing from payload: ghost\.js/);});
test('a payload file missing from the manifest is rejected',()=>{const d=makeArtifact();let id;editManifest(d,m=>{m.files=m.files.filter(f=>f.path!=='index.html');m.releaseId=sha(JSON.stringify(m.files));id=m.releaseId;});editArtifactJson(d,a=>{a.releaseId=id;});
  const r=hash(d);assert.notEqual(r.status,0);assert.match(r.stderr,/not in manifest: index\.html/);});
test('an audio entry that disagrees with the file list, or a catalog track without manifest audio, is rejected',()=>{
  const d=makeArtifact();editManifest(d,m=>{m.audio[0].sha256='3'.repeat(64);});let r=hash(d);assert.notEqual(r.status,0);assert.match(r.stderr,/audio entry disagrees/);
  const e=makeArtifact();editManifest(e,m=>{m.audio=m.audio.slice(1);m.tracks=1;});r=hash(e);assert.notEqual(r.status,0);assert.match(r.stderr,/catalog track without manifest audio|catalog has 2 tracks/);});
test('freeze/record refuse a directory whose manifest does not describe it',()=>{
  const d=makeArtifact();fs.rmSync(path.join(d,'artifact.json'));editManifest(d,m=>{m.files[0].sha256='4'.repeat(64);});
  const r=spawnSync(process.execPath,[tool,'record',d],{encoding:'utf8'});assert.notEqual(r.status,0);});
