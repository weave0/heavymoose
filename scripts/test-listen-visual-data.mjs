import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import verifier from './verify-listen-visual-data.cjs';
const {verifyVisualData}=verifier;
const hash='a'.repeat(64),replacement='b'.repeat(64);
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hm-viz-test-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const folder=path.join(dir,'visual-data');fs.mkdirSync(folder);
 const write=(name,obj)=>fs.writeFileSync(path.join(folder,name),JSON.stringify(obj));
 const side={schemaVersion:1,trackId:'song',sourceSha256:hash,stepMs:250,frames:'AAEC'};
 write('index.json',{schemaVersion:1,tracks:{song:hash}});write('song.json',side);
 return {dir,write,side,audio:[{id:'song',sha256:hash}]};
}
test('accepts exact recording and complete coverage',t=>{const f=fixture(t);assert.equal(verifyVisualData(f.dir,f.audio,{requireFull:true}),1);});
test('refuses replaced MP3 even when index and sidecar agree',t=>{const f=fixture(t);assert.throws(()=>verifyVisualData(f.dir,[{id:'song',sha256:replacement}]),/checksum mismatch/);});
test('refuses wrong sidecar hash and malformed frames',t=>{const f=fixture(t);f.write('song.json',{...f.side,sourceSha256:replacement});assert.throws(()=>verifyVisualData(f.dir,f.audio),/Invalid visual metadata/);f.write('song.json',{...f.side,frames:'AAEC!'});assert.throws(()=>verifyVisualData(f.dir,f.audio),/frames/);});
test('refuses missing coverage and unindexed sidecars',t=>{const f=fixture(t);assert.throws(()=>verifyVisualData(f.dir,[...f.audio,{id:'second',sha256:replacement}],{requireFull:true}),/cover every/);f.write('other.json',f.side);assert.throws(()=>verifyVisualData(f.dir,f.audio),/Unindexed/);});
test('allows empty optional ambient index but not complete release',t=>{const f=fixture(t);fs.unlinkSync(path.join(f.dir,'visual-data','song.json'));f.write('index.json',{schemaVersion:1,tracks:{}});assert.equal(verifyVisualData(f.dir,f.audio),0);assert.throws(()=>verifyVisualData(f.dir,f.audio,{requireFull:true}),/cover every/);});
