'use strict';
// Verify visual metadata against the exact MP3 hashes in the frozen release,
// not merely against another generated metadata file.
const fs=require('node:fs'),path=require('node:path');
function verifyVisualData(dir,audio,{requireFull=false}={}){
 const folder=path.join(dir,'visual-data'),indexPath=path.join(folder,'index.json');
 if(!fs.existsSync(indexPath)){if(requireFull)throw Error('Missing visual-data index');return 0;}
 const index=JSON.parse(fs.readFileSync(indexPath,'utf8'));
 if(index.schemaVersion!==1||!index.tracks||typeof index.tracks!=='object'||Array.isArray(index.tracks))throw Error('Invalid visual-data index');
 const byId=new Map(audio.map(t=>[t.id,t.sha256]));
 const entries=Object.entries(index.tracks);
 if(requireFull&&entries.length!==audio.length)throw Error('Visual metadata does not cover every recording');
 const files=new Set(['index.json']);
 for(const [id,hash] of entries){
  if(!/^[a-z0-9-]{1,120}$/.test(id)||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash)||byId.get(id)!==hash)throw Error('Visual metadata recording checksum mismatch: '+id);
  const name=id+'.json';files.add(name);
  const d=JSON.parse(fs.readFileSync(path.join(folder,name),'utf8'));
  if(d.schemaVersion!==1||d.trackId!==id||d.sourceSha256!==hash||d.stepMs!==250||typeof d.frames!=='string'||d.frames.length>180000)throw Error('Invalid visual metadata: '+id);
  const frames=Buffer.from(d.frames,'base64');
  if(!frames.length||frames.length%3||frames.toString('base64')!==d.frames)throw Error('Invalid visual metadata frames: '+id);
 }
 for(const entry of fs.readdirSync(folder,{withFileTypes:true}))if(!entry.isFile()||!files.has(entry.name))throw Error('Unindexed visual metadata: '+entry.name);
 return entries.length;
}
module.exports={verifyVisualData};
