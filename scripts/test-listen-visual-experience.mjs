import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {watchCatalog} from '../listen/watch-catalog.mjs';
import {createWatchIndex,isEmbedEligible,isFreshSnapshot,renderWatch,renderVisual,decodeFeatures,sampleFeatures} from '../listen/visual-experience.mjs';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const cat=JSON.parse(read('listen/catalog.json'));
const tracks=new Map(cat.tracks.map(t=>[t.id,t])),albums=new Map(cat.albums.map(a=>[a.id,a]));
test('official snapshot has unique real video references and valid related track IDs',()=>{
  assert.equal(watchCatalog.channelId,'UCrGqGbSQYxxNAjsvlQ8tT8g');
  assert(watchCatalog.videos.length>=129);
  assert.equal(new Set(watchCatalog.videos.map(v=>v.id)).size,watchCatalog.videos.length);
  assert.equal(cat.tracks.length,196);
  for(const v of watchCatalog.videos){assert.match(v.id,/^[A-Za-z0-9_-]{11}$/);assert(v.title);assert(v.thumbnail.startsWith('https://i.ytimg.com/vi/'+v.id+'/'));if(v.trackId)assert(tracks.has(v.trackId));}
  const i=createWatchIndex();assert.equal(i.featured.id,'zfSzvucnFX8');assert(i.list('official').length>80);assert(i.list('linked').length>0);assert(i.byId.has(cat.feature.videoId));assert.equal(i.videos.filter(v=>isEmbedEligible(v)).length,129);
});
test('video embeds are opt-in and fail closed on unknown, kids, unavailable or blocked status',()=>{
  const v={id:'zfSzvucnFX8',availability:'public-verified',embeddable:true,madeForKids:false};
  assert(isEmbedEligible(v,watchCatalog,Date.parse(watchCatalog.statusCheckedAt)));
  for(const delta of [{availability:'public-snapshot'},{availability:'unavailable'},{madeForKids:true},{madeForKids:null},{embeddable:false},{embeddable:null},{id:'bad'}])assert(!isEmbedEligible({...v,...delta}));
  const detail=renderWatch(v.id,'all',tracks,albums);
  assert(detail.includes('data-watch-external'));assert(!detail.includes('<iframe'));assert(!detail.includes('autoplay=1'));
});
test('watch and visual pages are lazy, no player or visualization audio source at render',()=>{
  const page=renderWatch(null,'all',tracks,albums);assert(page.includes('See the sound.'));assert(!page.includes('<iframe'));
  const html=renderVisual();assert(html.includes('Ambient motion'));assert(html.includes('data-viz-mode="nebula"'));assert(html.includes('id="viz-canvas"'));
  assert(!/createMediaElementSource|new AudioContext|new Audio\(/.test(read('listen/visual-experience.mjs')));
  const app=read('listen/app.js');assert(app.includes('releaseVideo();supersede'));assert(app.includes('autoplay=0&playsinline=1'));assert(app.includes('audioMediaHandlers(false)'));
});
test('precomputed samples are validated, bounded and interpolated',()=>{
  const data={schemaVersion:1,trackId:'x',sourceSha256:'a'.repeat(64),stepMs:250,frames:'AAAA////'};
  const f=decodeFeatures(data,'x','a'.repeat(64));assert(f);assert.deepEqual(sampleFeatures(f,0),[0,0,0]);assert.deepEqual(sampleFeatures(f,.125),[.5,.5,.5]);assert.deepEqual(sampleFeatures(f,999),[1,1,1]);
  assert.equal(decodeFeatures(data,'y','a'.repeat(64)),null);assert.equal(decodeFeatures({...data,frames:'bad'},'x','a'.repeat(64)),null);
});
test('shell assets are consistent and audio cache guard remains',()=>{
  const sw=read('listen/sw.js'),html=read('listen/index.html');for(const s of ['visual-experience.mjs','watch-catalog.mjs','hm-emblem-96.webp','app.js?v=station-8','room.css?v=nightclub-3'])assert(sw.includes(s));assert(html.includes('data-view="watch"')&&html.includes('data-view="visualize"'));
  assert(sw.includes("event.request.headers.has('Range')"));
});

test('freshness and future status receipts fail closed',()=>{const t=Date.parse(watchCatalog.statusCheckedAt);assert(isFreshSnapshot(watchCatalog,t));assert(!isFreshSnapshot(watchCatalog,t+30*86400000));assert(!isFreshSnapshot(watchCatalog,t-2*86400000));assert(!isEmbedEligible(watchCatalog.videos[0],watchCatalog,t+30*86400000));});
