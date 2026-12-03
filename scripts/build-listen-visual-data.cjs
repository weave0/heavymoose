// Offline analysis of exact approved local recordings. No playback graph or audio delivery changes.
// Run after build-listen.cjs: node scripts/build-listen-visual-data.cjs --all
// Pilot: --track <id> --from-live --receipt (a single pinned source, never logs audio).
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),os=require('node:os'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),cat=JSON.parse(fs.readFileSync(path.join(root,'listen/catalog.json'))),pins=JSON.parse(fs.readFileSync(path.join(root,'listen/media-assets.json')));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const args=process.argv.slice(2),one=args.indexOf('--track'),id=one>=0?args[one+1]:null,all=args.includes('--all'),fromLive=args.includes('--from-live'),receipt=args.includes('--receipt');
if((!id&&!all)||(id&&all)||(fromLive&&!id)||(receipt&&!id))throw Error('Choose --all or --track <id>; --from-live and --receipt are pilot-only');
const output=path.join(root,'dist','listen','visual-data');
function analyze(file,t,hash){
 const pcm=execFileSync('ffmpeg',['-v','error','-nostdin','-i',file,'-vn','-ac','1','-ar','8000','-f','f32le','pipe:1'],{maxBuffer:128*1024*1024,timeout:180000});
 const block=2000,frames=[];let low=0,mid=0;
 for(let p=0;p<pcm.length;p+=block*4){let b=0,m=0,h=0,n=0;
  for(let q=p;q+4<=Math.min(p+block*4,pcm.length);q+=4){const x=pcm.readFloatLE(q);if(!Number.isFinite(x))throw Error('Invalid PCM');low+=.08*(x-low);mid+=.38*(x-mid);b+=low*low;m+=(mid-low)**2;h+=(x-mid)**2;n++;}
  if(n)frames.push([Math.sqrt(b/n),Math.sqrt(m/n),Math.sqrt(h/n)]);
 }
 if(!frames.length)throw Error('Empty audio analysis');
 const scales=[0,1,2].map(k=>{const s=frames.map(f=>f[k]).sort((a,b)=>a-b);return Math.max(.0001,s[Math.floor((s.length-1)*.95)]);});
 const bytes=Buffer.from(frames.flatMap(f=>f.map((x,k)=>Math.round(255*Math.min(1,x/scales[k])))));
 return {schemaVersion:1,trackId:t.id,sourceSha256:hash,stepMs:250,frames:bytes.toString('base64')};
}
(async()=>{
 const songs=id?cat.tracks.filter(t=>t.id===id):cat.tracks;
 if(!songs.length)throw Error('Unknown track');
 const index={schemaVersion:1,tracks:{}};
 if(!receipt){if(!fs.existsSync(path.join(root,'dist','listen','catalog.json')))throw Error('Build isolated Listening Room first');fs.mkdirSync(output,{recursive:true});if(!all&&fs.existsSync(path.join(output,'index.json'))){const prior=JSON.parse(fs.readFileSync(path.join(output,'index.json')));if(prior.schemaVersion===1)Object.assign(index.tracks,prior.tracks);}}
 for(const t of songs){
  if(!/^[a-z0-9-]{1,120}$/.test(t.id)||!/^\.\/assets\/audio\/[a-z0-9/.-]+\.mp3$/i.test(t.src))throw Error('Unsafe track path');
  const rel=t.src.slice(2),local=path.resolve(root,rel);if(!local.startsWith(path.join(root,'assets','audio')+path.sep))throw Error('Unsafe audio path');
  const pin=pins.find(p=>p.path===rel);let temp=null,file=local;
  try{
   if(fromLive&&!fs.existsSync(local)){
    if(!pin)throw Error('Pilot requires approved source pin');
    const r=await fetch(new URL(rel,'https://listen.heavymoose.com/'),{signal:AbortSignal.timeout(120000)});if(!r.ok)throw Error('Pinned pilot source unavailable');const b=Buffer.from(await r.arrayBuffer());if(b.length!==pin.bytes||sha(b)!==pin.sha256)throw Error('Pilot checksum mismatch');temp=fs.mkdtempSync(path.join(os.tmpdir(),'hm-visual-'));file=path.join(temp,'track.mp3');fs.writeFileSync(file,b);
   }
   const b=fs.readFileSync(file),hash=sha(b);if(pin&&(b.length!==pin.bytes||hash!==pin.sha256))throw Error('Pinned source mismatch: '+t.id);
   const data=analyze(file,t,hash);index.tracks[t.id]=hash;
   if(receipt)console.log('HM_VISUAL_PILOT '+JSON.stringify(data));else fs.writeFileSync(path.join(output,t.id+'.json'),JSON.stringify(data)+'\n');
  }finally{if(temp)fs.rmSync(temp,{recursive:true,force:true});}
 }
 if(!receipt)fs.writeFileSync(path.join(output,'index.json'),JSON.stringify(index)+'\n');
 console.log('Analyzed '+songs.length+' approved catalog recordings; compact visual metadata only.');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
