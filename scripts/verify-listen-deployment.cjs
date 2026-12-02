#!/usr/bin/env node
'use strict';
// Independently verify a DEPLOYED Listening Room against the local release manifest, file by file.
//   node scripts/verify-listen-deployment.cjs --base https://<preview>.heavymoose-listen.pages.dev [--expect-tracks 128] [--out evidence.json] [--wait-for-release 600]
// --wait-for-release SECONDS (propagation gate): before ANY bare MP3 URL is requested, poll (unique query strings
// only, so no cacheable bare-URL entry is created) until the live catalog.json and media-assets.json are
// byte-identical to this release (manifest releaseId) with the expected track count, and every catalog MP3
// answers a unique-query HEAD with 200, audio/mpeg and (when sent) the exact Content-Length. Times out with exit 1 and
// without probing bare MP3 URLs. Prevents a CDN from caching a pre-propagation HTML fallback for new audio.
// For every published file: HTTP 200, Content-Length, Content-Type and full-body SHA-256 must match the
// manifest written by verify-listen-release.cjs. Every catalog MP3 must additionally answer three
// byte-range probes (start, random middle, final bytes) with 206, a correct Content-Range and the exact
// bytes from the full download. The live catalog.json must equal the built one. Exit 1 on any failure.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
function args(argv){const o={base:null,expect:null,out:null,waitSeconds:0,waivePagesDevRange:false,manifest:path.join(root,'dist','listen-release-manifest.json'),dir:path.join(root,'dist','listen'),concurrency:6};
 for(let i=0;i<argv.length;i++){const a=argv[i],v=argv[i+1];
  if(a==='--base'){o.base=v;i++;}else if(a==='--expect-tracks'){o.expect=Number(v);i++;}else if(a==='--out'){o.out=v;i++;}
  else if(a==='--wait-for-release'){o.waitSeconds=Number(v);i++;if(!(o.waitSeconds>0))throw Error('--wait-for-release needs seconds > 0');}
  else if(a==='--waive-pages-dev-range-200')o.waivePagesDevRange=true;
  else if(a==='--manifest'){o.manifest=path.resolve(v);i++;}else if(a==='--concurrency'){o.concurrency=Number(v);i++;}else if(a==='--dir'){o.dir=path.resolve(v);i++;}else throw Error('Unknown option '+a);}
 if(!o.base||!/^https:\/\//.test(o.base))throw Error('Pass --base with an https:// deployment URL');
 if(!o.base.endsWith('/'))o.base+='/';
 // Owner waiver (2026-11-30): *.pages.dev never honours Range (always 200 + full body). Only there, and only
 // when the 200 body is the complete, SHA-verified file, a range probe is recorded as waived instead of failed.
 if(o.waivePagesDevRange&&!/\.pages\.dev$/.test(new URL(o.base).hostname))throw Error('--waive-pages-dev-range-200 is only valid for *.pages.dev hosts');
 return o;}
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
async function get(url,headers={},tries=3){let err;for(let i=0;i<tries;i++){try{const r=await fetch(url,{headers:{'cache-control':'no-cache',...headers},redirect:'follow',signal:AbortSignal.timeout(180000)});const body=Buffer.from(await r.arrayBuffer());return {status:r.status,headers:r.headers,body};}catch(e){err=e;await new Promise(r=>setTimeout(r,1500*(i+1)));}}throw err;}
async function pool(items,n,fn){const out=new Array(items.length);let i=0;await Promise.all(Array.from({length:n},async()=>{while(i<items.length){const k=i++;out[k]=await fn(items[k],k);}}));return out;}
function urlFor(base,rel){return new URL(rel.split('/').map(encodeURIComponent).join('/'),base).href;}
async function main(){
 const o=args(process.argv.slice(2));
 const m=JSON.parse(fs.readFileSync(o.manifest,'utf8'));
 const audioPaths=new Set(m.audio.map(a=>a.path));
 const stamp=Date.now().toString(36);
 if(o.waitSeconds){
  const want=f=>m.files.find(x=>x.path===f);const cat=want('catalog.json'),med=want('media-assets.json');
  if(!cat||!med)throw Error('manifest lacks catalog.json/media-assets.json');
  const deadline=Date.now()+o.waitSeconds*1000;let n=0,last='';
  const ready=async()=>{n++;const q='?propagation='+stamp+'-'+n;
   const c=await get(urlFor(o.base,'catalog.json')+q,{},1),d=await get(urlFor(o.base,'media-assets.json')+q,{},1);
   if(c.status!==200||sha(c.body)!==cat.sha256){let t='?';try{t=JSON.parse(c.body).tracks.length;}catch{}last='catalog.json not yet this release (status '+c.status+', tracks '+t+')';return false;}
   const tracks=JSON.parse(c.body.toString('utf8')).tracks.length;
   if(o.expect&&tracks!==o.expect){last='catalog has '+tracks+' tracks';return false;}
   if(d.status!==200||sha(d.body)!==med.sha256){last='media-assets.json not yet this release';return false;}
   const heads=await pool(m.audio,o.concurrency,async a=>{const f=m.files.find(x=>x.path===a.path);try{const r=await fetch(urlFor(o.base,a.path)+q,{method:'HEAD',headers:{'cache-control':'no-cache'},signal:AbortSignal.timeout(60000)});
     return r.status===200&&(r.headers.get('content-type')||'').includes('audio/mpeg')&&(r.headers.get('content-length')===null||Number(r.headers.get('content-length'))===f.bytes)?null:a.path+' '+r.status+' '+r.headers.get('content-type');}catch(e){return a.path+' '+e.message;}});
   const bad=heads.filter(Boolean);if(bad.length){last=bad.length+' MP3s not yet served as audio (e.g. '+bad[0]+')';return false;}
   return true;};
  console.log('Propagation gate: waiting up to '+o.waitSeconds+' s for release '+m.releaseId.slice(0,16)+' ('+(o.expect||'?')+' tracks) before probing any MP3...');
  for(;;){if(await ready())break;if(Date.now()>deadline){console.error('DEPLOYMENT VERIFICATION FAILED: propagation gate timed out after '+o.waitSeconds+' s: '+last+'. No bare MP3 URL was requested.');process.exitCode=1;return;}
   console.log('  not yet: '+last);await new Promise(r=>setTimeout(r,10000));}
  console.log('Propagation gate passed after '+n+' poll(s): live catalog.json and media-assets.json match release '+m.releaseId.slice(0,16)+'; all '+m.audio.length+' MP3s served as audio.');
 }
 // Page routes: Pages serves index.html at "/" (and redirects /index.html), so check "/" against it.
 const files=m.files.filter(f=>!['_headers','_redirects'].includes(f.path));
 const results=await pool(files,o.concurrency,async f=>{
  const rel=f.path==='index.html'?'':f.path.replace(/(^|\/)index\.html$/,'$1');
  const url=urlFor(o.base,rel)+(audioPaths.has(f.path)?'':'?v='+stamp);
  const r={path:f.path,url,ok:false,problems:[]};
  try{
   const full=await get(url);
   r.status=full.status;r.contentType=full.headers.get('content-type');r.contentLength=full.headers.get('content-length');
   const hash=sha(full.body);r.sha256=hash;r.bytes=full.body.length;
   if(full.status!==200)r.problems.push('status '+full.status);
   if(full.body.length!==f.bytes)r.problems.push('bytes '+full.body.length+' != '+f.bytes);
   if(hash!==f.sha256)r.problems.push('sha256 mismatch');
   if(r.contentLength!==null&&Number(r.contentLength)!==f.bytes)r.problems.push('content-length '+r.contentLength);
   if(f.type&&!(r.contentType||'').includes(f.type))r.problems.push('content-type '+r.contentType+' (want '+f.type+')');
   if(audioPaths.has(f.path)){
    if(r.contentLength===null)r.problems.push('audio response has no Content-Length');
    const mid=Math.floor(Math.random()*Math.max(1,f.bytes-70000))+1;
    const probes=[[0,1023],[mid,mid+65535],[f.bytes-1024,f.bytes-1]];
    r.ranges=[];
    for(const [s,e] of probes){
     const p=await get(url,{range:`bytes=${s}-${e}`});
     const cr=p.headers.get('content-range');const good=p.status===206&&cr===`bytes ${s}-${e}/${f.bytes}`&&p.body.equals(full.body.subarray(s,e+1));
     const waived=!good&&o.waivePagesDevRange&&p.status===200&&!cr&&p.body.length===f.bytes&&sha(p.body)===f.sha256;
     r.ranges.push({range:`${s}-${e}`,status:p.status,contentRange:cr,ok:good,waived});
     if(waived)r.rangeWaived=true;else if(!good)r.problems.push(`range ${s}-${e}: ${p.status} ${cr}`);
    }
    if(!/bytes/i.test(full.headers.get('accept-ranges')||'')&&!r.rangeWaived)r.problems.push('Accept-Ranges missing');
   }
  }catch(e){r.problems.push('fetch error: '+e.message);}
  r.ok=r.problems.length===0;
  if(!r.ok)console.error('FAIL '+f.path+': '+r.problems.join('; '));
  return r;
 });
 const problems=[];
 // Missing audio must answer 404 with Cache-Control no-store (nested assets/audio/404.html), never the SPA shell.
 // Uses a fresh, never-requested path so nothing cacheable is created even if the rule were absent.
 let missingAudio=null;
 {const nf=m.files.find(x=>x.path==='assets/audio/404.html');
  const r=await get(urlFor(o.base,'assets/audio/listen/heavy-moose/__missing-'+stamp+'-'+crypto.randomBytes(4).toString('hex')+'/01.mp3'),{},1);
  missingAudio={status:r.status,contentType:r.headers.get('content-type'),cacheControl:r.headers.get('cache-control'),cfCacheStatus:r.headers.get('cf-cache-status')};
  const bad=[];if(r.status!==404)bad.push('status '+r.status);if(!/no-store/i.test(missingAudio.cacheControl||''))bad.push('cache-control '+missingAudio.cacheControl);
  if(/audio/i.test(missingAudio.contentType||''))bad.push('content-type '+missingAudio.contentType);if(!nf||sha(r.body)!==nf.sha256)bad.push('body is not the audio 404 page');
  if(bad.length)problems.push('missing audio URL is not a non-cacheable 404: '+bad.join('; '));else console.log('VERIFIED: missing audio URL -> 404, '+missingAudio.cacheControl);}
 const live=await get(urlFor(o.base,'catalog.json')+'?v=c'+stamp);
 let liveCatalog=null;try{liveCatalog=JSON.parse(live.body.toString('utf8'));}catch{problems.push('live catalog.json is not JSON');}
 const built=JSON.parse(fs.readFileSync(path.join(o.dir,'catalog.json'),'utf8')); // the artifact being verified (--dir), not whatever dist/ holds now
 if(liveCatalog&&JSON.stringify(liveCatalog)!==JSON.stringify(built))problems.push('live catalog.json differs from built catalog');
 if(liveCatalog&&o.expect&&liveCatalog.tracks.length!==o.expect)problems.push('live catalog has '+liveCatalog.tracks.length+' tracks, expected '+o.expect);
 if(o.expect&&m.audio.length!==o.expect)problems.push('release manifest has '+m.audio.length+' audio files, expected '+o.expect);
 const audioOk=results.filter(r=>audioPaths.has(r.path)&&r.ok).length;
 const failed=results.filter(r=>!r.ok);
 const summary={releaseId:m.releaseId,base:o.base,checkedAt:new Date().toISOString(),files:results.length,filesOk:results.length-failed.length,audio:m.audio.length,audioOk,rangeProbes:results.reduce((n,r)=>n+(r.ranges?r.ranges.length:0),0),rangeProbes206:results.reduce((n,r)=>n+(r.ranges?r.ranges.filter(x=>x.ok).length:0),0),waiver:o.waivePagesDevRange?{type:'pages.dev range 200 (full SHA-verified body) accepted for preview only',approvedBy:'owner decision t10s2, 2026-11-30',filesWaived:results.filter(r=>r.rangeWaived).length}:null,missingAudio,liveTracks:liveCatalog?liveCatalog.tracks.length:null,problems:[...problems,...failed.map(f=>f.path+': '+f.problems.join('; '))]};
 summary.rangeVerified=summary.rangeProbes>0&&summary.rangeProbes206===summary.rangeProbes; // false on pages.dev: report as a limitation, never as a pass
 if(o.out)fs.writeFileSync(o.out,JSON.stringify({summary,results},null,1)+'\n');
 console.log(`AUDIO ${audioOk}/${m.audio.length} verified (200 + length + type + SHA-256`+(summary.rangeProbes206===summary.rangeProbes&&summary.rangeProbes>0?` + ${summary.rangeProbes206} range probes answered 206 with exact bytes)`:')'));
 if(summary.waiver&&summary.rangeProbes206<summary.rangeProbes)console.log(`RANGE LIMITATION: ${summary.rangeProbes-summary.rangeProbes206}/${summary.rangeProbes} range probes were answered 200 + full body (pages.dev); `+
  `byte-range (206) behaviour was NOT verified on this host. Only the full bodies were SHA-verified. It must be verified on the custom domain.`);
 console.log(`FILES ${summary.filesOk}/${summary.files} published files byte-identical; live catalog tracks: ${summary.liveTracks}`);
 if(summary.problems.length){console.error('DEPLOYMENT VERIFICATION FAILED:\n - '+summary.problems.join('\n - '));process.exitCode=1;}
 else console.log('DEPLOYMENT VERIFIED: '+o.base);
}
main().catch(e=>{console.error('DEPLOYMENT VERIFICATION FAILED: '+e.message);process.exitCode=1;});
