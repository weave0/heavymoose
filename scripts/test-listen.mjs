import test from 'node:test';
import './test-listen-exclusive.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {audit,parseArgs,deriveLocation,classify}=require('./audit-listen-library.cjs');
import {restore,nextId,searchCatalog,enqueueNext,moveInQueue,extendQueue,catalogRelease,reconcileRelease,libraryIds} from '../listen/player.mjs';
import {createLibraryBackup,mergeLibraryBackup,BACKUP_FORMAT} from '../listen/library-backup.mjs';
import {createDiagnostics,sanitize,DIAG_KEY,DIAG_FORMAT} from '../listen/diagnostics.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const catalog=JSON.parse(fs.readFileSync(path.join(root,'listen/catalog.json'),'utf8'));
test('catalog references are unique, complete and use existing local assets',()=>{
  for(const group of ['artists','albums','tracks'])assert.equal(new Set(catalog[group].map(x=>x.id)).size,catalog[group].length);
  const artists=new Set(catalog.artists.map(x=>x.id)),albums=new Map(catalog.albums.map(x=>[x.id,x]));
  for(const a of catalog.albums){assert(artists.has(a.artistId));assert(a.tracks.length<=a.expectedTracks);for(const id of a.tracks)assert(catalog.tracks.some(t=>t.id===id&&t.albumId===a.id));}
  for(const t of catalog.tracks){assert(artists.has(t.artistId));assert(albums.get(t.albumId).tracks.includes(t.id));assert.equal(typeof t.downloadAllowed,'boolean');const b=fs.readFileSync(path.resolve(root,t.src));assert(b.subarray(0,3).toString()==='ID3'||(b[0]===0xff&&(b[1]&0xe0)===0xe0),'Invalid MP3: '+t.src);}
  for(const url of [...catalog.artists.map(x=>x.image),...catalog.albums.map(x=>x.cover),...catalog.tracks.map(x=>x.src)]){
    assert(url.startsWith('./assets/'));const p=path.resolve(root,url);assert(p.startsWith(path.join(root,'assets')+path.sep));const size=fs.statSync(p).size;assert(size>100);assert(size<25*1024*1024);
  }
});
test('persisted state rejects stale ids, invalid modes and malformed storage',()=>{
  assert.equal(restore('{',catalog.tracks).repeat,'off');
  assert.equal(restore('null',catalog.tracks).queue.length,0);
  const id=catalog.tracks[0].id,s=restore(JSON.stringify({queue:[id,id,'deleted'],likes:[id,'deleted'],current:'deleted',volume:8,repeat:'invalid',time:-1}),catalog.tracks);
  assert.deepEqual(s.queue,[id]);assert.deepEqual(s.likes,[id]);assert.equal(s.current,null);assert.equal(s.volume,1);assert.equal(s.time,0);assert.equal(s.repeat,'off');
});
test('queue advances, stops, wraps, repeats one and avoids current when shuffling',()=>{
  const s={queue:['a','b','c'],current:'b',repeat:'off',shuffle:false};
  assert.equal(nextId(s),'c');assert.equal(nextId(s,-1),'a');assert.equal(nextId({...s,current:'c'}),null);
  assert.equal(nextId({...s,current:'c',repeat:'all'}),'a');assert.equal(nextId({...s,repeat:'one'},1,true),'b');assert.equal(nextId({...s,repeat:'one'}),'c');
  assert.equal(nextId({...s,shuffle:true},1,false,()=>0),'a');assert.equal(nextId({...s,shuffle:true},1,false,()=>.99),'c');assert.equal(nextId({...s,queue:[]}),null);
});
test('search matches artist, album and title without case sensitivity',()=>{
  assert(searchCatalog(catalog,'DJ SHARIFF').tracks.length>0);assert(searchCatalog(catalog,'temper').albums.some(a=>a.id==='temper'));assert(searchCatalog(catalog,'  boots on concrete ').tracks.length>0);assert.equal(searchCatalog(catalog,'no-match-184819').tracks.length,0);
});
test('shell cache excludes automatic audio caching and is scoped to the app',()=>{
  const sw=fs.readFileSync(path.join(root,'listen/sw.js'),'utf8');assert(sw.includes("event.request.headers.has('Range')"));assert(!sw.match(/const SHELL=.*\.mp3/));
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'listen/manifest.webmanifest'),'utf8'));assert.equal(manifest.scope,'./');assert.equal(manifest.start_url,'./');
});
test('Restricted feature preserves the supplied nine-song sequence and listening-only settings',()=>{
  const a=catalog.albums.find(a=>a.id==='80s-maybe-included');assert(a);assert.equal(catalog.feature.albumId,a.id);assert.equal(catalog.feature.videoId,'mde4tAc-s9o');
  const songs=a.tracks.map(id=>catalog.tracks.find(t=>t.id===id));
  assert.deepEqual(songs.map(t=>t.title),["80's Opening Song",'Juggle','Bat Attack','FF','Less Of A Fan','Fly To',"Somethin'",'In Context',"80's Close"]);
  assert(songs.every(t=>t.downloadAllowed===false));assert.equal(a.expectedTracks,9);
});
test('album importer validates, dry-runs, imports into an isolated fixture and refuses duplicates',()=>{
  fs.mkdirSync(path.join(root,'dist'),{recursive:true});
  const fixture=fs.mkdtempSync(path.join(root,'dist/ingest-test-'));
  fs.mkdirSync(path.join(fixture,'scripts'));fs.mkdirSync(path.join(fixture,'listen'));fs.mkdirSync(path.join(fixture,'album'));
  fs.copyFileSync(path.join(root,'scripts/ingest-listen.cjs'),path.join(fixture,'scripts/ingest-listen.cjs'));
  fs.writeFileSync(path.join(fixture,'listen/catalog.json'),JSON.stringify({artists:[],albums:[],tracks:[]}));
  fs.copyFileSync(path.resolve(root,catalog.tracks[0].src),path.join(fixture,'album/01.mp3'));
  fs.copyFileSync(path.resolve(root,catalog.albums[0].cover),path.join(fixture,'album/cover.jpg'));
  const input={id:'test-release',artist:{id:'test-artist',name:'Test Artist'},title:'Test Release',streamingAllowed:true,downloadAllowed:false,tracks:[{file:'01.mp3',title:'Test Song'}]};
  const metadata=path.join(fixture,'album/album.json');fs.writeFileSync(metadata,JSON.stringify(input));
  const run=apply=>spawnSync(process.execPath,[path.join(fixture,'scripts/ingest-listen.cjs'),path.join(fixture,'album'),...(apply?['--apply']:[])],{encoding:'utf8'});
  assert.equal(run(false).status,0);assert.equal(JSON.parse(fs.readFileSync(path.join(fixture,'listen/catalog.json'))).albums.length,0);
  input.tracks[0].file='../01.mp3';fs.writeFileSync(metadata,JSON.stringify(input));assert.notEqual(run(false).status,0);
  input.tracks[0].file='01.mp3';input.streamingAllowed=false;fs.writeFileSync(metadata,JSON.stringify(input));assert.notEqual(run(false).status,0);
  input.streamingAllowed=true;fs.writeFileSync(metadata,JSON.stringify(input));assert.equal(run(true).status,0);
  const imported=JSON.parse(fs.readFileSync(path.join(fixture,'listen/catalog.json')));assert.equal(imported.artists[0].name,'Test Artist');assert.equal(imported.tracks[0].downloadAllowed,false);assert(fs.existsSync(path.resolve(fixture,imported.tracks[0].src)));assert.notEqual(run(true).status,0);
});

test('Shuffle All visits each track once before a cycle may restart',()=>{
  const q=['one','two','three','four','five'],state={queue:q,current:'one',shuffle:true,shuffleSeen:['one'],repeat:'off',upNext:[]};
  const visited=new Set(['one']);
  for(let i=1;i<q.length;i++){
    const choice=nextId(state,1,true,()=>.99);
    assert(choice&&!visited.has(choice),'Repeated before the queue was exhausted');
    visited.add(choice);state.current=choice;state.shuffleSeen.push(choice);
  }
  assert.equal(visited.size,q.length);
  assert.equal(nextId(state,1,true),null);
  state.repeat='all';
  const another=nextId(state,1,true,()=>0);
  assert(another&&another!==state.current,'Repeat All must start a new cycle');
});
test('Play Next stays prioritized over shuffle, and queue helpers do not duplicate songs',()=>{
  const q=['a','b','c'];
  assert.deepEqual(enqueueNext(q,'a','c'),['a','c','b']);
  assert.deepEqual(enqueueNext(q,'a','new'),['a','new','b','c']);
  assert.deepEqual(moveInQueue(q,2,-1),['a','c','b']);
  assert.deepEqual(moveInQueue(q,0,-1),q);
  assert.deepEqual(extendQueue(['b','a'],['a','c','d','c','b']),['b','a','c','d']);
  const state={queue:q,current:'a',shuffle:true,shuffleSeen:['a'],repeat:'off',upNext:['c']};
  assert.equal(nextId(state,1,false,()=>0),'c');
});
test('v1 likes and positions migrate without loss; new playlists and recent songs are safe',()=>{
  const a=catalog.tracks[0].id,b=catalog.tracks[1].id;
  const prior=restore(JSON.stringify({likes:[a,a,b],queue:[a,b],current:a,time:82,shuffle:true}),catalog.tracks);
  assert.deepEqual(prior.likes,[a,b]);
  assert.equal(prior.time,82);assert.equal(prior.continuous,true);assert.deepEqual(prior.playlists,[]);
  const newer=restore(JSON.stringify({
    likes:[b],queue:[a,b],upNext:[b,'ghost'],shuffleSeen:[a,'ghost'],recent:[b,a,b,'ghost'],
    continuous:false,playlists:[{id:'road-mix',name:' Road Mix ',ids:[a,a,b,'ghost']},{id:'bad',name:'',ids:[a]}]
  }),catalog.tracks);
  assert.deepEqual(newer.upNext,[b]);assert.deepEqual(newer.shuffleSeen,[a]);
  assert.deepEqual(newer.recent,[b,a]);assert.equal(newer.continuous,false);
  assert.deepEqual(newer.playlists,[{id:'road-mix',name:'Road Mix',ids:[a,b]}]);
});
test('mobile controls, explicit all-library actions and restricted audio safeguards remain present',()=>{
  const html=fs.readFileSync(path.join(root,'listen/index.html'),'utf8');
  const app=fs.readFileSync(path.join(root,'listen/app.js'),'utf8');
  const css=fs.readFileSync(path.join(root,'listen/room.css'),'utf8');
  const sw=fs.readFileSync(path.join(root,'listen/sw.js'),'utf8');
  for(const value of ['id="full-player"','id="full-seek"','id="full-like"','id="save-dialog"','#playlists','#recent'])assert(html.includes(value),value);
  for(const value of ['data-shuffle-all','data-playlist-start','data-save-queue','setPositionState','seekbackward','seekforward','state.continuous'])assert(app.includes(value),value);
  assert(css.includes('min-width:44px'));assert(sw.includes('gfv-room-shell-v16'));
  assert(!/const SHELL=[^\n]*\.(mp3|wav|m4a)/.test(sw));
  assert(catalog.tracks.filter(t=>t.albumId==='80s-maybe-included').every(t=>t.downloadAllowed===false));
});


test('read-only library scanner audits nested masters, downloaded originals, duplicates and catalog matches',async()=>{
  fs.mkdirSync(path.join(root,'dist'),{recursive:true});
  const fixture=fs.mkdtempSync(path.join(root,'dist/library-audit-fixture-'));
  const source=path.join(fixture,'Heavy Moose');
  const albumFolder=path.join(source,'80s Maybe Included');
  const numberedFolder=path.join(albumFolder,'03_bst_attack22');
  const originals=path.join(albumFolder,'Original Downloads');
  fs.mkdirSync(numberedFolder,{recursive:true});
  fs.mkdirSync(originals,{recursive:true});
  const master=path.join(numberedFolder,'master_B_reference_320.mp3');
  const download=path.join(originals,'03 - Bat Attack.mp3');
  const empty=path.join(originals,'00 - Placeholder.mp3');
  const wav=path.join(albumFolder,'01 - Opening.wav');
  const cover=path.join(albumFolder,'cover.jpg');
  const zip=path.join(albumFolder,'OriginalDownloads.zip');
  const bytes=Buffer.from('SAMPLE_FIXTURE_RECORDING_NOT_REAL_AUDIO');
  fs.writeFileSync(master,bytes);
  fs.writeFileSync(download,bytes);
  fs.writeFileSync(empty,Buffer.alloc(0));
  fs.writeFileSync(wav,Buffer.from('RIFF0000WAVEfmt '));
  fs.writeFileSync(cover,Buffer.from('fixture-cover'));
  fs.writeFileSync(zip,Buffer.from('fixture-archive'));
  const outside=path.join(fixture,'report');
  const result=await audit(source,outside,{noProbe:true});
  assert.equal(result.counts.scannedAudio,4);
  assert.equal(result.counts.zeroByteFiles,1);
  assert.equal(result.counts.exactDuplicateGroups,1);
  assert.equal(result.counts.catalogMatches,1);
  assert.equal(result.counts.archivesNeedingManualExtraction,1);
  assert.equal(result.counts.ffprobeUsed,false);
  assert.equal(result.counts.changedAudioFiles,0);
  assert.deepEqual(fs.readFileSync(master),bytes);
  assert.deepEqual(fs.readFileSync(download),bytes);
  const details=JSON.parse(fs.readFileSync(path.join(outside,'inventory.json'),'utf8'));
  assert.equal(details.files.length,4);
  assert(details.files.every(f=>f.streamingAllowed===null && f.downloadAllowed===false));
  assert(details.files.every(f=>!Object.prototype.hasOwnProperty.call(f,'absolutePath')));
  const albumResult=JSON.parse(fs.readFileSync(path.join(outside,'album-suggestions.json'),'utf8'));
  const album=albumResult.albums.find(a=>a.catalogAlbumId==='80s-maybe-included');
  assert(album,'Known Listening Room release should be recognized');
  assert.equal(album.album,'80s Maybe Included');
  assert(album.covers.some(c=>c==='80s Maybe Included/cover.jpg'));
  const masterEntry=details.files.find(f=>f.relativePath.endsWith('master_B_reference_320.mp3'));
  assert.equal(masterEntry.album,'80s Maybe Included');
  assert.equal(masterEntry.trackNumber,3);
  assert.equal(masterEntry.titleSource,'numbered folder');
  assert.equal(masterEntry.sourceKind,'master/reference');
  assert(masterEntry.duplicateGroup,'Downloaded original should be recorded as an exact duplicate');
  assert(fs.readFileSync(path.join(outside,'summary.md'),'utf8').includes('OriginalDownloads.zip'));
  assert(fs.readFileSync(path.join(outside,'inventory.csv'),'utf8').includes('catalogAlbumId'));
  assert.equal(fs.statSync(wav).size,16);
});
test('library scanner validates options, scores source versions and skips its own nested output',async()=>{
  const opts=parseArgs(['E:\\art\\MUSIC\\Heavy Moose','--no-probe','--out','C:\\temp\\Music Audit']);
  assert.equal(opts.noProbe,true);assert.equal(opts.source,'E:\\art\\MUSIC\\Heavy Moose');
  assert.equal(opts.out,'C:\\temp\\Music Audit');
  assert.throws(()=>parseArgs(['--unknown']),/Unknown option/);
  const master=classify('LP/masters/song.flac',1000,{},'.flac');
  assert.equal(master.role,'lossless source');
  assert(master.flags.includes('CONVERSION_NEEDED_FOR_CURRENT_INGESTER'));
  const draft=classify('LP/rough-demo/song.mp3',1000,{},'.mp3');
  assert(draft.reviewRank<master.reviewRank);
  const parsed=deriveLocation('C:\\music','C:\\music\\a\\track.mp3',{});
  assert(parsed.album);
  const folder=fs.mkdtempSync(path.join(root,'dist/library-nested-output-'));
  const src=path.join(folder,'music'),out=path.join(src,'Albums','_audit');
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'should-not-count.mp3'),Buffer.from('ignored'));
  const valid=path.join(src,'Albums','01 - Valid.mp3');
  fs.writeFileSync(valid,Buffer.from('fixture'));
  const result=await audit(src,out,{noProbe:true,noHash:true});
  assert.equal(result.counts.scannedAudio,1);
  assert.equal(result.counts.exactDuplicateGroups,0);
  assert(fs.existsSync(valid));
});

test('no-account collection backup exports only catalog IDs and merges without erasing likes',()=>{
  const [a,b,c,d]=catalog.tracks.slice(0,4).map(t=>t.id);
  const old=restore(JSON.stringify({
    likes:[a],queue:[a,b],current:a,time:43,
    playlists:[{id:'mix-original',name:'Originals',ids:[a,b]}]
  }),catalog.tracks);
  const fromPhone=restore(JSON.stringify({
    likes:[b,c],queue:[c,d],current:c,time:13,
    continuous:false,
    playlists:[{id:'mix-road',name:'Road Mix',ids:[b,c]},{id:'mix-original',name:'Originals',ids:[b,c]}],
    recent:[c,b]
  }),catalog.tracks);
  const text=createLibraryBackup(fromPhone,catalog.tracks,new Date('2026-11-30T16:00:00.000Z'));
  const backup=JSON.parse(text);
  assert.equal(backup.format,BACKUP_FORMAT);
  assert.equal(backup.exportedAt,'2026-11-30T16:00:00.000Z');
  assert(!text.includes('assets/audio'),'No audio path or music content should be included in a library backup');
  const merged=mergeLibraryBackup(text,old,catalog.tracks);
  assert.deepEqual(merged.state.likes,[a,b,c]);
  assert.deepEqual(merged.state.queue,[a,b],'Existing queue must not be replaced');
  assert.equal(merged.state.current,a);
  assert.equal(merged.state.time,43);
  assert.equal(merged.state.playlists.length,2);
  assert.deepEqual(merged.state.playlists.find(p=>p.id==='mix-original').ids,[a,b,c]);
  assert.equal(merged.summary.addedLikes,2);
  assert.equal(merged.summary.addedPlaylists,1);
  const newPhone=mergeLibraryBackup(text,restore(null,catalog.tracks),catalog.tracks);
  assert.deepEqual(newPhone.state.likes,[b,c]);
  assert.deepEqual(newPhone.state.queue,[c,d]);
  assert.equal(newPhone.state.current,c);
  assert.equal(newPhone.state.time,13);
  assert.equal(newPhone.state.continuous,false);
});
test('collection restore rejects wrong format, oversize file and unknown track IDs',()=>{
  const id=catalog.tracks[0].id,empty=restore(null,catalog.tracks);
  assert.throws(()=>mergeLibraryBackup('{',empty,catalog.tracks),/not valid JSON/);
  assert.throws(()=>mergeLibraryBackup(JSON.stringify({format:'other',version:1,collection:{likes:[],playlists:[]}}),empty,catalog.tracks),/compatible/);
  assert.throws(()=>mergeLibraryBackup('x'.repeat(1024*1024+1),empty,catalog.tracks),/1 MB/);
  const data=JSON.stringify({format:BACKUP_FORMAT,version:1,collection:{
    likes:[id,'fake-track'],playlists:[{id:'mix-road',name:'Road Mix',ids:[id,'fake-track']}],
    queue:['fake-track'],recent:['fake-track']
  }});
  const result=mergeLibraryBackup(data,empty,catalog.tracks);
  assert.deepEqual(result.state.likes,[id]);
  assert.deepEqual(result.state.queue,[]);
  assert.deepEqual(result.state.playlists[0].ids,[id]);
  assert.equal(result.summary.skippedUnknownTrackReferences,4);
});
test('PWA install has real 192/512 icons, visible entry point and noncached listening-only music',()=>{
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'listen/manifest.webmanifest'),'utf8'));
  const icons=manifest.icons.filter(i=>i.type==='image/png');
  for(const size of [192,512]){
    const meta=icons.find(i=>i.sizes===size+'x'+size);
    assert(meta,'Missing '+size+'px raster PWA icon');
    const file=path.join(root,'listen',meta.src.replace(/^\.\//,''));
    const bytes=fs.readFileSync(file);
    assert.deepEqual(bytes.subarray(0,8),Buffer.from([137,80,78,71,13,10,26,10]));
    assert.equal(bytes.readUInt32BE(16),size);
    assert.equal(bytes.readUInt32BE(20),size);
  }
  const html=fs.readFileSync(path.join(root,'listen/index.html'),'utf8');
  assert(html.includes('id="install" class="install-cta"'));
  assert(html.includes('id="install-help"'));
  assert(html.includes('id="backup-file"'));
  const app=fs.readFileSync(path.join(root,'listen/app.js'),'utf8');
  assert(app.includes('beforeinstallprompt'));
  assert(app.includes('createLibraryBackup'));
  assert(app.includes('mergeLibraryBackup'));
  assert(app.includes('data-export-library'));
  const sw=fs.readFileSync(path.join(root,'listen/sw.js'),'utf8');
  assert(sw.includes('gfv-room-shell-v16'));
  assert(sw.includes('library-backup.mjs'));
  assert(!/const SHELL=[^\n]*\.(mp3|wav|m4a)/.test(sw));
});
test('approved-albums launcher only requests read-only inventory outside the source folder',()=>{
  const script=fs.readFileSync(path.join(root,'scripts/run-approved-albums-audit.cmd'),'utf8');
  assert(script.includes('C:\\Heavy Moose\\Approved Album Tracks'));
  assert(script.includes('C:\\Heavy Moose\\Approved Album Audit'));
  assert(script.includes('audit-listen-library.cjs'));
  assert(!script.includes('--apply'));
});


test('approved source importer is read-only by default, SHA-pinned, idempotent, and refuses tampered media',()=>{
  fs.mkdirSync(path.join(root,'dist'),{recursive:true});
  const fixture=fs.mkdtempSync(path.join(root,'dist/approved-import-fixture-'));
  const source=path.join(fixture,'my-originals');
  fs.mkdirSync(source,{recursive:true});
  fs.mkdirSync(path.join(fixture,'scripts'),{recursive:true});
  fs.mkdirSync(path.join(fixture,'listen/staging'),{recursive:true});
  const mp3=path.join(source,'approved.mp3');
  const bytes=Buffer.from([0x49,0x44,0x33,0x04,0x00,0x00,0x00,0x00,0x00,0x00,0x11,0x11]);
  fs.writeFileSync(mp3,bytes);
  const hash=createHash('sha256').update(bytes).digest('hex');
  fs.copyFileSync(path.join(root,'scripts/prepare-approved-albums.cjs'),path.join(fixture,'scripts/prepare-approved-albums.cjs'));
  const albums=[['double-t-moose',17],['argh',13],['dark-cloud-circuit',12],['december-in-july',10],['nebulous-breakfast',15],['yippee-ki-yay',21],['word',15]];
  const metadata={
    schemaVersion:1,fileCount:103,artistId:'heavy-moose',
    albums:albums.map(([id,n])=>({id,title:id,expectedTracks:n,tracks:Array.from({length:n},(_,i)=>({
      number:i+1,title:'Track '+(i+1),titleStatus:id==='word'?'FILENAME_INFERRED_NOT_VERIFIED':'PUBLISHED_SOURCE_VERIFIED',
      relativeTarget:'assets/audio/listen/heavy-moose/'+id+'/'+String(i+1).padStart(2,'0')+'.mp3',
      sha256:hash,bytes:bytes.length,reviewFlags:id==='word'?['OFFICIAL_TITLE_UNVERIFIED']:[]
    }))}))
  };
  fs.writeFileSync(path.join(fixture,'listen/staging/approved-albums-assets.json'),JSON.stringify(metadata));
  fs.writeFileSync(path.join(fixture,'listen/catalog.json'),JSON.stringify({
    artists:[{id:'heavy-moose',name:'Heavy Moose'}],
    albums:albums.map(([id,n])=>({id,artistId:'heavy-moose',expectedTracks:n,tracks:[]})),
    tracks:[]
  }));
  fs.writeFileSync(path.join(fixture,'listen/media-assets.json'),'[]');
  const run=(apply=false)=>spawnSync(process.execPath,[path.join(fixture,'scripts/prepare-approved-albums.cjs'),'--source',source,...(apply?['--apply']:[])],{encoding:'utf8',timeout:30000});
  assert.equal(run(false).status,0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(fixture,'listen/catalog.json'))).tracks.length,0,'Dry run modified catalog');
  assert.equal(run(true).status,0,'Apply must succeed without modifying originals');
  const saved=JSON.parse(fs.readFileSync(path.join(fixture,'listen/catalog.json')));
  const pins=JSON.parse(fs.readFileSync(path.join(fixture,'listen/media-assets.json')));
  assert.equal(saved.tracks.length,103);assert.equal(pins.length,103);
  assert.equal(saved.tracks.filter(t=>t.metadataStatus==='provisional').length,15);
  assert(saved.tracks.every(t=>t.downloadAllowed===false));
  assert.deepEqual(fs.readFileSync(mp3),bytes,'Source music changed');
  assert.equal(run(true).status,0,'Repeated import must be idempotent');
  const target=path.join(fixture,metadata.albums[0].tracks[0].relativeTarget);
  fs.writeFileSync(target,'tampered');
  const refused=run(true);
  assert.notEqual(refused.status,0);
  assert.match(refused.stderr,/different recording/);
  assert.equal(fs.readFileSync(target,'utf8'),'tampered','Importer must not overwrite conflicting media');
});


test('whole-library listening is configured for repeat-all after one no-repeat cycle',()=>{
  const app=fs.readFileSync(path.join(root,'listen/app.js'),'utf8');
  assert(app.includes("function shuffleAll(){state.repeat='all'"));
  assert(app.includes("if(key==='all')state.repeat='all'"));
  assert(app.includes("t.metadataStatus==='provisional'"));
  assert(app.includes('Nonstop Shuffle All:'));
});


test('batch 3 staging accepts only reviewed full albums and preserves the baseline',()=>{
  const {validatePlan}=require('./prepare-approved-batch3.cjs');
  const read=name=>JSON.parse(fs.readFileSync(path.join(root,'listen',name),'utf8'));
  const source=read('staging/approved-batch3-audit.json'), release=read('staging/approved-batch3-release.json'), pins=read('media-assets.json');
  assert.equal(source.albums.reduce((n,a)=>n+a.tracks.length,0),50);
  assert.equal(new Set(source.albums.flatMap(a=>a.tracks.map(t=>t.sha256))).size,49);
  const pas=source.albums.find(a=>a.id==='pas-de-l-art');
  assert.equal(pas.tracks[3].sha256,pas.tracks[4].sha256);
  const before=JSON.stringify([catalog,pins]);
  const p=validatePlan(source,release,catalog,pins,['fwomp']);
  assert.equal(p.tracks.length,11);
  assert.equal(JSON.stringify([catalog,pins]),before);
  assert.throws(()=>validatePlan(source,release,catalog,pins,['unknown-album']),/held/);
  assert.throws(()=>validatePlan(source,release,catalog,pins,['fwomp','fwomp']),/repeated/);
  const changed=structuredClone(release);
  changed.albums.find(a=>a.id==='fwomp').tracks[0].title=null;
  assert.throws(()=>validatePlan(source,changed,catalog,pins,['fwomp']),/Unresolved/);
  const substitute=structuredClone(release);
  substitute.albums.find(a=>a.id==='fwomp').tracks[0].sha256='f'.repeat(64);
  assert.throws(()=>validatePlan(source,substitute,catalog,pins,['fwomp']),/documented owner approval/);
  const duplicate=structuredClone(release),fw=duplicate.albums.find(a=>a.id==='fwomp');
  fw.tracks[1].sha256=fw.tracks[0].sha256;
  fw.tracks[1].bytes=fw.tracks[0].bytes;
  fw.tracks[1].replacementApproval={approvedByOwner:true,evidence:'test fixture'};
  // The duplicate must be rejected either by the pin-preservation gate or duplicate gate.
  assert.throws(()=>validatePlan(source,duplicate,catalog,pins,['fwomp']),/Duplicate audio|Existing media pin|Existing track/);
  const held=structuredClone(release);
  held.albums=held.albums.filter(a=>a.id!=='pas-de-l-art');
  assert.throws(()=>validatePlan(source,held,catalog,pins,['pas-de-l-art']),/held/);
});

test('missing audio answers a non-cacheable 404 page, never the SPA shell; batch 3 lives under a fresh path',()=>{
  const {AUDIO_404_PATH,AUDIO_404_HTML,writeAudioNotFound}=require('./listen-audio-404.cjs');
  const tmp=fs.mkdtempSync(path.join(fs.realpathSync(require('node:os').tmpdir()),'listen-404-'));
  try{
    const written=writeAudioNotFound(tmp);
    assert.equal(path.relative(tmp,written).split(path.sep).join('/'),AUDIO_404_PATH);
    assert.equal(AUDIO_404_PATH,'assets/audio/404.html');
    assert.equal(fs.readFileSync(written,'utf8'),AUDIO_404_HTML);
    assert.ok(!fs.existsSync(path.join(tmp,'404.html')),'no top-level 404.html (keeps SPA routes)');
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
  const index=fs.readFileSync(path.join(root,'listen','index.html'),'utf8');
  assert.notEqual(AUDIO_404_HTML,index);
  assert.ok(!/<script/i.test(AUDIO_404_HTML)&&!/manifest|sw\.js/.test(AUDIO_404_HTML));
  assert.ok(!fs.existsSync(path.join(root,'listen','404.html')));
  assert.match(fs.readFileSync(path.join(root,'scripts','build-listen.cjs'),'utf8'),/writeAudioNotFound\(out\)/);
  const release=JSON.parse(fs.readFileSync(path.join(root,'listen','staging','approved-batch3-release.json'),'utf8'));
  assert.equal(release.pathSegment,'b3r2');
  for(const a of release.albums)for(const tr of a.tracks)assert.equal(tr.relativeTarget,'assets/audio/listen/heavy-moose/b3r2/'+a.id+'/'+String(tr.number).padStart(2,'0')+'.mp3');
  const ids=new Set(catalog.tracks.map(x=>x.id));assert.equal(ids.size,catalog.tracks.length);
  for(const tr of catalog.tracks.filter(x=>['fwomp','nutha','pas-de-l-art'].includes(x.albumId)))assert.match(tr.src,/^\.\/assets\/audio\/listen\/heavy-moose\/b3r2\//);
});

test('Shuffle All over the full catalog reaches every song, Batch 3 included, before repeating',()=>{
  const library=libraryIds(catalog);
  assert.equal(library.length,catalog.tracks.length);assert.equal(new Set(library).size,library.length);
  for(const album of ['fwomp','nutha','pas-de-l-art'])assert(library.some(id=>catalog.tracks.find(t=>t.id===id).albumId===album),album+' missing from the library');
  let seed=7;const rnd=()=>((seed=Math.imul(seed,1103515245)+12345>>>0)/2**32);
  for(let run=0;run<5;run++){
    const state={queue:library,current:library[Math.floor(rnd()*library.length)],shuffle:true,repeat:'all',upNext:[],shuffleSeen:[]};
    state.shuffleSeen=[state.current];const visited=new Set([state.current]);
    for(let i=1;i<library.length;i++){const id=nextId(state,1,true,rnd);assert(id&&!visited.has(id),'repeat before cycle end');visited.add(id);state.current=id;state.shuffleSeen.push(id);}
    assert.equal(visited.size,library.length);
    assert(['fwomp-01','nutha-01','pas-de-l-art-24'].every(id=>visited.has(id)));
  }
});

test('a queue saved under an older catalog release is rebuilt with the new songs; chosen album queues are kept',()=>{
  const release=catalogRelease(catalog.tracks);assert.match(release,/^\d+-[0-9a-z]+$/);
  assert.notEqual(release,catalogRelease(catalog.tracks.slice(0,128)));
  assert.equal(release,catalogRelease([...catalog.tracks].reverse()));
  // Freeze the historical 128-song fixture positively: newer albums must not become part of it.
  const historicalAlbums=new Set(['knock-knock-merica','flipside-rituals','dj-shariff-merica','80s-maybe-included','argh','dark-cloud-circuit','december-in-july','double-t-moose','nebulous-breakfast','word','yippee-ki-yay']);
  const old=catalog.tracks.filter(t=>historicalAlbums.has(t.albumId)).map(t=>t.id);
  assert.equal(old.length,128);
  // Legacy state (before release/queueSource existed): Shuffle All queue of the 128 earlier songs.
  const legacy=restore(JSON.stringify({queue:old,current:old[5],shuffle:true,repeat:'all',shuffleSeen:old.slice(0,10),likes:[old[1]],playlists:[{id:'p1',name:'Mine',ids:[old[2]]}]}),catalog.tracks);
  assert.equal(legacy.release,null);assert.equal(legacy.queueSource,null);
  const r=reconcileRelease(legacy,catalog);
  assert(r.changed&&r.rebuilt);assert.equal(r.state.queue.length,libraryIds(catalog).length);assert.deepEqual(new Set(r.state.queue),new Set(libraryIds(catalog)));assert.equal(r.state.queueSource,'all');assert.equal(r.state.release,release);
  assert(r.state.queue.includes('nutha-07')&&r.state.queue.includes('pas-de-l-art-02'));
  assert.equal(r.state.current,old[5]);assert.deepEqual(r.state.shuffleSeen,old.slice(0,10));
  assert.deepEqual(r.state.likes,[old[1]]);assert.deepEqual(r.state.playlists[0].ids,[old[2]]);
  // Unchanged release: nothing happens.
  const again=reconcileRelease(r.state,catalog);assert.equal(again.changed,false);assert.equal(again.state,r.state);
  // An album queue the listener chose stays exactly as chosen.
  const word=catalog.albums.find(a=>a.id==='word').tracks;
  const albumState=restore(JSON.stringify({queue:word,current:word[0],queueSource:'list',release:'128-old',repeat:'off'}),catalog.tracks);
  const kept=reconcileRelease(albumState,catalog);assert(kept.changed&&!kept.rebuilt);assert.deepEqual(kept.state.queue,word);
  // A persisted state round-trips release and queueSource.
  const round=restore(JSON.stringify(r.state),catalog.tracks);assert.equal(round.release,release);assert.equal(round.queueSource,'all');
});

test('locked-screen continuous play: one audio element, advance from ended with play() first, full media session',()=>{
  const app=fs.readFileSync(path.join(root,'listen/app.js'),'utf8');
  const html=fs.readFileSync(path.join(root,'listen/index.html'),'utf8');
  assert.equal((html.match(/<audio\b/g)||[]).length,1);assert(!/new Audio\(/.test(app),'app must reuse its single audio element');
  assert(app.includes("if(intent!=='playing'||!audio.ended||recovery)"));
  const play=app.slice(app.indexOf('async function playTrack('),app.indexOf('function updateMediaMetadata('));
  assert(play.indexOf('audio.src=t.src')<play.indexOf('const starting=audio.play();'));
  assert(play.indexOf('const starting=audio.play();')<play.indexOf('persist();syncPlayer();'),'play() must be requested before storage/DOM work');
  assert(play.indexOf('const starting=audio.play();')<play.indexOf('updateMediaMetadata(t);'),'play() precedes metadata work');
  assert(!/await[^;]*\n?[^;]*const starting/.test(play.slice(0,play.indexOf('const starting'))),'no await before play()');
  assert(app.includes("if(audio.ended)return;"),'the pause that precedes ended must not be read as a user pause');
  for(const action of ['play','pause','stop','nexttrack','previoustrack','seekto','seekbackward','seekforward'])assert(new RegExp('\\b'+action+':').test(app),action);
  assert(app.includes('setPositionState')&&app.includes('new MediaMetadata('));
  assert(!/Range:\s*'bytes=/.test(app)&&!/fetch\(t\.src/.test(app),'no speculative audio fetch (measured: the cancelled prewarm received 0 body bytes)');
  assert(!/setTimeout\([^)]*skip\(/.test(app)&&!/requestAnimationFrame\([^)]*skip\(/.test(app),'advance must not depend on timers');
  assert(app.includes("updateViaCache:'none'")&&app.includes('refreshCatalog'));
});

test('playback intent: every user command goes through one intent/token path; recovery is bounded and never skips',()=>{
  const app=fs.readFileSync(path.join(root,'listen/app.js'),'utf8');
  // The element is paused only through pauseElement(), which marks the pause as ours.
  assert.equal((app.match(/audio\.pause\(\)/g)||[]).length,1);assert(app.includes('function pauseElement(){if(!audio.paused){internalPause=1;audio.pause();}}'));
  for(const fn of ['userPlay','userPause','userStop','userSkip','userSeek','supersede','cancelRecovery','scheduleRecovery','attemptRecovery'])assert(new RegExp('function '+fn+'\\(').test(app),fn);
  // Media Session and buttons are routed through the same commands.
  for(const [a,f] of [['play','userPlay'],['pause','userPause'],['stop','userStop'],['nexttrack','userSkip'],['previoustrack','userSkip'],['seekto','userSeek']])assert(new RegExp(a+':[^\\n]*'+f).test(app),a+' -> '+f);
  // Bounded retries; the exhausted path tells the listener and does not advance.
  const m=/const RETRY_DELAYS=\[([^\]]+)\]/.exec(app);assert(m,'retry schedule');const d=m[1].split(',').map(Number);assert(d.length>=2&&d.length<=6&&d.every(x=>x>0&&x<=15000));
  const rec=app.slice(app.indexOf('function attemptRecovery('),app.indexOf('\n}',app.indexOf('function attemptRecovery('))+2);
  assert(!/skip\(/.test(rec)&&!/playTrack\(/.test(rec),'recovery reloads the same recording, it never skips');
  assert(/recovery\.position/.test(rec)&&/loadedmetadata/.test(rec),'recovery resumes at the remembered position');
  assert(/token!==playToken|token===playToken/.test(rec),'recovery checks its token');
  // Stale play() completions cannot overwrite newer state.
  assert(app.includes("token===playToken && generation===sourceGeneration && e.name!=='AbortError' && !audio.error"));
  assert(!/autoRetried/.test(app),'old single blind retry removed');
});

test('diagnostics: off by default, bounded, debounced writes, sanitized, export/clear',()=>{
  const store=new Map();const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  let pending=[];const schedule=(fn)=>{pending.push(fn);return pending.length;};const cancel=()=>{pending=[];};
  const d=createDiagnostics({storage,schedule,cancel,max:5,now:()=>Date.UTC(2026,11,1)});
  assert.equal(d.enabled,false);assert.equal(d.record('play',{}),false);assert.equal(d.size,0);
  d.setEnabled(true);assert.equal(JSON.parse(store.get(DIAG_KEY)).enabled,true);
  const writesBefore=store.get(DIAG_KEY);
  for(let i=0;i<9;i++)d.record('cmd',{cmd:'next',i,t:1.23456});
  assert.equal(d.size,5,'bounded buffer');assert.equal(store.get(DIAG_KEY),writesBefore,'no synchronous storage write per event');
  assert.equal(pending.length,1,'one debounced write');pending.shift()();assert.equal(JSON.parse(store.get(DIAG_KEY)).events.length,5);
  assert.deepEqual(sanitize({src:'https://listen.heavymoose.com/assets/audio/x.mp3',path:'/assets/a',ok:true,n:1.23456,deep:{u:'a@b.c',v:2},'bad key':1,obj:{x:{y:1}}}),{src:'[redacted]',path:'[redacted]',ok:true,n:1.23,deep:{u:'[redacted]',v:2},obj:{}});
  const ex=d.exportData({app:'station-4',release:'178-80bpze',tracks:178,url:'https://x'});
  assert.equal(ex.format,DIAG_FORMAT);assert.equal(ex.app,'station-4');assert.equal(ex.url,'[redacted]');assert.equal(ex.events.length,5);
  assert(!/https?:|\/assets\//.test(JSON.stringify(ex)),'no URLs in an export');
  const again=createDiagnostics({storage,schedule,cancel});assert.equal(again.enabled,true);assert.equal(again.size,5,'persists across reloads');
  d.clear();assert.equal(d.size,0);assert.equal(JSON.parse(store.get(DIAG_KEY)).events.length,0);
  const app=fs.readFileSync(path.join(root,'listen/app.js'),'utf8');
  const diagCalls=app.match(/diag\('[^']*'[^;]*/g)||[];assert(diagCalls.length>=10,'diagnostic events recorded');
  assert(!diagCalls.some(c=>/steering|bluetooth|audio.?focus|android.?auto|headset|car\b/i.test(c)),'no invented event sources in diagnostics');
  assert(!/sendBeacon|navigator\.sendBeacon|XMLHttpRequest/.test(app),'no remote telemetry');
  const sw=fs.readFileSync(path.join(root,'listen/sw.js'),'utf8');assert(sw.includes("'./diagnostics.mjs'"));
});


test('After Dark canon uses accessible neon controls and a coherent PWA shell',()=>{
  const css=fs.readFileSync(path.join(root,'listen/room.css'),'utf8');
  const html=fs.readFileSync(path.join(root,'listen/index.html'),'utf8');
  const sw=fs.readFileSync(path.join(root,'listen/sw.js'),'utf8');
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'listen/manifest.webmanifest'),'utf8'));
  assert(css.includes('--accent:#ff55cd')&&css.includes('--cyan:#52f5ec')&&css.includes('--bg:#09060f'));
  assert(!/--lime|#d7fa7c|#111414/i.test(css));
  assert(html.includes('room.css?v=nightclub-6')&&sw.includes('room.css?v=nightclub-6'));
  assert.equal(manifest.theme_color,'#09060f');assert.equal(manifest.background_color,'#09060f');
  const lum=hex=>{const rgb=hex.match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];};
  const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
  for(const [a,b] of [['ff55cd','18091a'],['52f5ec','181025'],['b7a6c8','30154b'],['f8f2ff','09060f']])assert(contrast(a,b)>=4.5,a+' / '+b);
  for(const size of [192,512]){
    const png=fs.readFileSync(path.join(root,'listen','icon-'+size+'.png'));
    // Icons are now derived from the approved robotic HM emblem (see test-listen-brand.mjs for exact sizes/budget).
    assert.equal(png.readUInt32BE(16),size);assert.equal(png.readUInt32BE(20),size);
    assert(!png.includes(Buffer.from([215,250,124])));
  }
});
