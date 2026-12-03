// Local test server: serves a built Listening Room directory; /assets/audio/* that is not present
// locally is forwarded (with Range) to the production host. Mirrors Pages: nested assets/audio/404.html
// with no-store for missing audio, SPA index.html fallback elsewhere. Test use only.
// Pass 'none' as the upstream to disable the production fallback: a release gate must prove the frozen
// copy on its own, so a missing local MP3 then answers the no-store 404 instead of production's bytes.
import http from 'node:http';import {Transform} from 'node:stream';import fs from 'node:fs';import path from 'node:path';import https from 'node:https';
const [dir,port='3020',upstream='https://listen.heavymoose.com']=process.argv.slice(2);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.ico':'image/x-icon','.webmanifest':'application/manifest+json','.mp3':'audio/mpeg'};
// Fault controls for SIMULATED network failures (test use only):
//   /__ctl?rate=BYTES_PER_SEC   throttle audio bodies (0 = unthrottled)
//   /__ctl?drop=SUBSTRING        destroy active and new audio connections whose path contains it ('' clears)
const ctl={rate:0,drop:''};const live=new Set();
const throttle=()=>new Transform({transform(chunk,_e,cb){if(!ctl.rate)return cb(null,chunk);const parts=[];for(let i=0;i<chunk.length;i+=4096)parts.push(chunk.subarray(i,i+4096));
 const step=()=>{if(!parts.length)return cb();if(!ctl.rate){for(const p of parts.splice(0))this.push(p);return cb();}const p=parts.shift();this.push(p);setTimeout(step,Math.max(1,Math.round(p.length/ctl.rate*1000)));};step();}});
function audioOut(req,res,p,status,h,src){
 if(ctl.drop&&p.includes(ctl.drop)){req.socket.destroy();return;}
 res.writeHead(status,h);if(req.method==='HEAD')return res.end();
 const entry={p,req,res};live.add(entry);res.on('close',()=>{live.delete(entry);src.destroy?.();});
 const t=throttle();const end=()=>{try{res.destroy();}catch{}};src.on('error',end);t.on('error',end);res.on('error',()=>{});src.pipe(t).pipe(res);}
// A test server must not die because a client (or a simulated drop) closed a socket mid-stream.
process.on('uncaughtException',e=>console.error('server error (kept running):',e.code||e.message));
http.createServer((req,res)=>{
 req.on('error',()=>{});res.on('error',()=>{});
 const u=new URL(req.url,'http://x');
 if(u.pathname==='/__ctl'){if(u.searchParams.has('rate'))ctl.rate=+u.searchParams.get('rate');if(u.searchParams.has('drop')){ctl.drop=u.searchParams.get('drop');if(ctl.drop)for(const e of live)if(e.p.includes(ctl.drop))e.req.socket.destroy();}
  res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify(ctl));}let p=decodeURIComponent(u.pathname);if(p.endsWith('/'))p+='index.html';
 const root=path.resolve(dir);const file=path.resolve(root,'.'+p);
 if((file===root||file.startsWith(root+path.sep))&&fs.existsSync(file)&&fs.statSync(file).isFile()){
  const size=fs.statSync(file).size;const type=types[path.extname(file)]||'application/octet-stream';
  const h={'content-type':type,'accept-ranges':'bytes','cache-control':p==='/sw.js'?'no-cache':'public, max-age=0, must-revalidate'};
  const m=/bytes=(\d*)-(\d*)/.exec(req.headers.range||'');
  const isAudio=type==='audio/mpeg';
  if(m){const s=m[1]?+m[1]:size-+m[2];const e=m[1]&&m[2]?Math.min(+m[2],size-1):size-1;const hh={...h,'content-range':`bytes ${s}-${e}/${size}`,'content-length':e-s+1};
   if(isAudio)return audioOut(req,res,p,206,hh,fs.createReadStream(file,{start:s,end:e}));res.writeHead(206,hh);if(req.method==='HEAD')return res.end();return fs.createReadStream(file,{start:s,end:e}).pipe(res);}
  if(isAudio)return audioOut(req,res,p,200,{...h,'content-length':size},fs.createReadStream(file));
  res.writeHead(200,{...h,'content-length':size});if(req.method==='HEAD')return res.end();return fs.createReadStream(file).pipe(res);
 }
 if(upstream!=='none'&&p.startsWith('/assets/audio/')&&p.endsWith('.mp3')&&!p.includes('__missing')){
  if(ctl.drop&&p.includes(ctl.drop)){req.socket.destroy();return;}
  const up=https.request(upstream+u.pathname,{method:req.method,headers:req.headers.range?{range:req.headers.range}:{}},r=>{const h={...r.headers};delete h['set-cookie'];audioOut(req,res,p,r.statusCode,h,r);});
  up.on('error',()=>{res.writeHead(502);res.end();});return up.end();
 }
 if(p.startsWith('/assets/audio/')){const nf=path.join(root,'assets/audio/404.html');res.writeHead(404,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});return res.end(fs.existsSync(nf)?fs.readFileSync(nf):'Not found');}
 res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'public, max-age=0, must-revalidate'});res.end(fs.readFileSync(path.join(root,'index.html')));
}).listen(+port,'127.0.0.1',()=>console.log('serving',dir,'on',port));
