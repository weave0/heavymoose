// Read-only YouTube status verification. Never print credentials or request URLs.
(async()=>{
 const {watchCatalog}=await import('../listen/watch-catalog.mjs');
 const key=process.env.YOUTUBE_API_KEY;
 if(!key){console.log('HM_VIDEO_STATUS_UNAVAILABLE: no configured credential');return;}
 const all=watchCatalog.videos.map(v=>v.id),statuses=[];
 for(let i=0;i<all.length;i+=50){
  const ids=all.slice(i,i+50),url=new URL('https://www.googleapis.com/youtube/v3/videos');
  url.search=new URLSearchParams({part:'snippet,status',id:ids.join(','),key});
  let res;try{res=await fetch(url,{signal:AbortSignal.timeout(30000)});}catch{throw Error('YouTube status request failed');}
  if(!res.ok)throw Error('YouTube status HTTP '+res.status);
  const data=await res.json(),map=new Map((data.items||[]).map(v=>[v.id,v]));
  for(const id of ids){const v=map.get(id),s=v?.status,owned=v?.snippet?.channelId===watchCatalog.channelId;
   statuses.push([id,!!owned&&s?.privacyStatus==='public'&&s?.uploadStatus==='processed',typeof s?.embeddable==='boolean'?s.embeddable:null,typeof s?.madeForKids==='boolean'?s.madeForKids:null]);}
 }
 const receipt={checkedAt:new Date().toISOString(),channelId:watchCatalog.channelId,statuses};
 console.log('HM_VIDEO_STATUS '+JSON.stringify(receipt));
 if(process.argv.includes('--apply')){
  const fs=require('node:fs'),path=require('node:path'),m=structuredClone(watchCatalog),map=new Map(statuses.map(v=>[v[0],v]));
  m.statusCheckedAt=receipt.checkedAt;
  for(const v of m.videos){const [,pub,embed,kids]=map.get(v.id);v.availability=pub?'public-verified':'unavailable';v.embeddable=embed;v.madeForKids=kids;}
  fs.writeFileSync(path.join(__dirname,'../listen/watch-catalog.mjs'),'// Official-channel metadata and verified YouTube status receipt; refresh within 30 days.\nexport const watchCatalog='+JSON.stringify(m)+';\n');
 }
})().catch(e=>{console.error(e.message);process.exitCode=1;});
