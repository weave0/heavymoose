import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validateWatch,isFresh,filterVideos,pageVideos,youtubeUrl,trackWatchId} from '../listen/watch.mjs';
const json=name=>JSON.parse(fs.readFileSync(new URL('../listen/'+name,import.meta.url),'utf8'));
const snapshot=json('watch-catalog.json'),catalog=json('catalog.json');
test('Watch snapshot is verified-channel only, unique, valid and preserves full audio catalog',()=>{
  assert.equal(validateWatch(snapshot,catalog).videos.length,129);
  assert.equal(new Set(snapshot.videos.map(v=>v.id)).size,129);
  assert.equal(catalog.tracks.length,196);assert.equal(catalog.albums.length,39);
  assert.equal(snapshot.videos.filter(v=>v.collection==='music-videos').length,91);
  assert.equal(snapshot.videos.filter(v=>v.trackId).length,1);
  assert.equal(trackWatchId('heavy-moose-80s-maybe-included-3'),catalog.feature.videoId);
  assert.equal(trackWatchId('heavy-moose-mooseium-1'),null);
});
test('Watch metadata expiry and malformed manifest fail closed',()=>{
  const checked=Date.parse(snapshot.verifiedAt);
  assert.equal(isFresh(snapshot,checked+86400000),true);
  assert.equal(isFresh(snapshot,checked+30*86400000),false);
  assert.equal(isFresh(snapshot,checked-1),false);
  assert.throws(()=>validateWatch({...snapshot,videos:[...snapshot.videos,snapshot.videos[0]]},catalog));
  assert.throws(()=>validateWatch({...snapshot,videos:[{...snapshot.videos[0],thumbnail:'https://evil.example/image.jpg'},...snapshot.videos.slice(1)]},catalog));
  assert.equal(youtubeUrl('https://evil.example'),null);
  assert.throws(()=>validateWatch({...snapshot,videos:[{...snapshot.videos[0],embedStatus:'allowed'},...snapshot.videos.slice(1)]},catalog));
});
test('Watch filtering, stable newest order, search and bounded pages',()=>{
  const all=filterVideos(snapshot.videos);assert.equal(all[0].id,'zfSzvucnFX8');
  assert.equal(filterVideos(all,'music-videos').length,91);
  assert(filterVideos(all,'all','Poofs for Blazin').some(v=>v.id==='YaSYfBoMBF0'));
  assert.equal(pageVideos(all,1).items.length,12);assert.equal(pageVideos(all,999).current,11);
  assert.equal(pageVideos([],1).items.length,0);
});
test('Watch metadata and third-party streams are not in offline shell; no new embed or audio engine',()=>{
  const sw=fs.readFileSync(new URL('../listen/sw.js',import.meta.url),'utf8');
  const source=fs.readFileSync(new URL('../listen/watch.mjs',import.meta.url),'utf8');
  assert(sw.includes("'./watch.mjs'"));assert(sw.includes("'./watch.css?v=watch-1'"));
  assert(!sw.includes('watch-catalog.json'));
  assert(!source.includes('createElement(\'iframe\')'));assert(!source.includes('localStorage'));
});
