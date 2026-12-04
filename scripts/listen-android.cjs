// "Get the Android app" page for the Listening Room (listen.heavymoose.com/android/).
// Source of truth: listen/android/latest.json (in Git; metadata only). The signed APK it names is a local
// release artifact in the Git-ignored assets/android/ folder. The build refuses unless that file exists and
// matches the manifest's size and SHA-256 exactly, then fills the page's version/size/SHA-256/signer fields.
// latest.json is also the in-app update manifest the Android app reads (no identifiers are sent).
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const HEX64=/^[0-9a-f]{64}$/;
function readManifest(file){
  const m=JSON.parse(fs.readFileSync(file,'utf8'));
  const bad=w=>{throw Error('listen/android/latest.json: '+w);};
  if(m.schema!==1)bad('schema must be 1');
  if(m.packageName!=='com.heavymoose.listen')bad('packageName');
  if(!Number.isInteger(m.versionCode)||m.versionCode<1)bad('versionCode');
  if(typeof m.versionName!=='string'||!m.versionName||m.versionName.length>40)bad('versionName');
  if(typeof m.url!=='string'||!/^[A-Za-z0-9._-]+\.apk$/.test(m.url))bad('url must be a bare .apk file name next to latest.json');
  if(!HEX64.test(m.sha256||''))bad('sha256');
  if(!HEX64.test(m.signerSha256||''))bad('signerSha256');
  if(!Number.isInteger(m.size)||m.size<1||m.size>25*1024*1024)bad('size (Cloudflare Pages files must be under 25 MiB)');
  return m;
}
function buildAndroidDownload(root,out){
  const src=path.join(root,'listen','android','latest.json');
  if(!fs.existsSync(src))return null;
  const m=readManifest(src);
  const apk=path.join(root,'assets','android',m.url);
  if(!fs.existsSync(apk))throw Error('Android APK missing: stage the signed '+m.url+' in assets/android/ (Git-ignored) before building');
  const bytes=fs.readFileSync(apk);
  const sha=crypto.createHash('sha256').update(bytes).digest('hex');
  if(bytes.length!==m.size||sha!==m.sha256)throw Error('assets/android/'+m.url+' does not match latest.json (size '+bytes.length+', sha256 '+sha+')');
  const dir=path.join(out,'android');
  fs.copyFileSync(apk,path.join(dir,m.url));
  const page=path.join(dir,'index.html');
  const fields={VERSION_NAME:m.versionName,VERSION_CODE:String(m.versionCode),APK_FILE:m.url,SIZE_BYTES:String(m.size),
    SIZE_MB:(m.size/1048576).toFixed(1),SHA256:m.sha256,SIGNER_COLON:m.signerSha256.toUpperCase().match(/../g).join(':'),RELEASED:m.released||''};
  let html=fs.readFileSync(page,'utf8').replace(/\{\{([A-Z0-9_]+)\}\}/g,(all,k)=>{if(!(k in fields))throw Error('Unknown field '+all+' in android/index.html');return fields[k].replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));});
  fs.writeFileSync(page,html);
  console.log('Android download page: '+m.versionName+' (versionCode '+m.versionCode+'), '+m.url+' '+m.size+' bytes sha256 '+m.sha256.slice(0,16)+'…, signer '+m.signerSha256.slice(0,16)+'…');
  return m;
}
module.exports={buildAndroidDownload,readManifest};
