import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../listen/app.js',import.meta.url),'utf8');
const escapeSource=source.slice(source.indexOf('const esc='),source.indexOf('\n',source.indexOf('const esc=')));
const renderSource=source.slice(source.indexOf('function exclusiveBadge('),source.indexOf('function newPlaylist('));
assert(escapeSource&&renderSource,'Load the actual application rendering functions');

function fixture(overrides={}){
  const artist={id:'heavy-moose',name:'Heavy Moose',image:'./assets/artist.png'};
  const album=(id,title,n,extra={})=>({id,title,artistId:artist.id,year:2026,genre:'Music',cover:`./assets/${id}.png`,expectedTracks:n,tracks:Array.from({length:n},(_,i)=>`${id}-${i+1}`),...extra});
  const albums=[album('restricted','Restricted',9),album('mooseium','Mooseium',18,{appExclusive:true,exclusiveReleaseNumber:1,...overrides}),album('existing','Existing release',2)];
  return {artists:[artist],albums,tracks:albums.flatMap(a=>a.tracks.map(id=>({id,title:id,artistId:artist.id,albumId:a.id,src:`./assets/${id}.mp3`,downloadAllowed:false}))),feature:{albumId:'restricted',label:'Restricted',statement:'Still playing.',videoId:'fixture',videoTitle:'Bat Attack'}};
}

function renderer(catalog){
  const main={innerHTML:''},search={value:''};
  const context=vm.createContext({catalog,main,artists:new Map(catalog.artists.map(a=>[a.id,a])),albums:new Map(catalog.albums.map(a=>[a.id,a])),tracks:new Map(catalog.tracks.map(t=>[t.id,t])),state:{likes:[],recent:[],queue:[],playlists:[]},location:{hash:'#discover'},document:{querySelectorAll:()=>[]},$:selector=>selector==='#search'?search:null,syncPlayer:()=>{},releaseVideo:()=>{},visualizer:{unmount(){},mount(){},update(){}},watchLink:()=>'',watch:{list:()=>[]},isFreshSnapshot:()=>true,URLSearchParams});
  vm.runInContext(escapeSource+'\n'+renderSource,context);
  return {context,main,run:code=>vm.runInContext(code,context),render:hash=>{context.location.hash=hash;context.render();return main.innerHTML;}};
}

test('app exclusive: first designated album appears between quick start and existing feature',()=>{
  const r=renderer(fixture()),html=r.render('#discover');
  assert(html.indexOf('quick-start')<html.indexOf('exclusive-feature'));
  assert(html.indexOf('exclusive-feature')<html.indexOf('restricted-hero'));
  assert(html.includes('FIRST APP-EXCLUSIVE ALBUM'));
  assert(html.includes('18 songs. Available here in the Heavy Moose Listening Room.'));
  assert(html.includes('id="first-exclusive-title">Mooseium</h2>'));
  assert(html.includes('data-start="mooseium"'));
  assert(html.includes('aria-labelledby="first-exclusive-title"'));
  assert(html.includes('restricted-video'),'Existing video remains');
});

test('app exclusive: absent, false or malformed optional flags keep the original discovery content',()=>{
  for(const flags of [{appExclusive:undefined,exclusiveReleaseNumber:undefined},{appExclusive:false},{appExclusive:'true'},{exclusiveReleaseNumber:'1'},{exclusiveReleaseNumber:2}]){
    const r=renderer(fixture(flags)),html=r.render('#discover');
    assert(!html.includes('exclusive-feature'));
    assert(html.includes('quick-start')&&html.includes('restricted-hero'));
  }
  const c=fixture();c.albums=c.albums.filter(a=>a.id!=='mooseium');
  assert(!renderer(c).render('#discover').includes('exclusive-feature'));
  assert.equal(renderer(fixture({tracks:[]})).run('firstExclusiveFeature()'),'','Do not advertise an unplayable first exclusive');
});

test('app exclusive: cards and album detail show the designation without dropping any release',()=>{
  const c=fixture(),r=renderer(c),html=r.render('#albums');
  assert.equal((html.match(/<article class="album">/g)||[]).length,c.albums.length);
  for(const a of c.albums)assert(html.includes(`href="#album/${a.id}"`),a.id);
  assert.equal((html.match(/APP EXCLUSIVE/g)||[]).length,1);
  const detail=r.render('#album/mooseium');
  assert(detail.includes('APP EXCLUSIVE'));
  assert(detail.includes('data-start="mooseium"')&&detail.includes('data-shuffle-album="mooseium"'));
  assert.equal((detail.match(/data-track=/g)||[]).length,18);
  assert(!r.render('#album/existing').includes('APP EXCLUSIVE'));
});

test('app exclusive: catalog title, artwork and id are escaped in the actual feature and card functions',()=>{
  const attack='x"\'><img src=x onerror="bad">&';
  const c=fixture({id:attack,title:attack,cover:attack}),r=renderer(c);
  for(const html of [r.run('firstExclusiveFeature()'),r.run('albumCard(catalog.albums[1])')]){
    assert(!html.includes('<img src=x onerror='));
    assert(!html.includes(attack));
    assert(html.includes('&lt;img src=x onerror=&quot;bad&quot;&gt;&amp;'));
    assert(html.includes('&quot;&#39;&gt;'));
  }
  const detail=renderer(fixture({title:attack,cover:attack})).render('#album/mooseium');
  assert(!detail.includes(attack));
  assert(detail.includes('&lt;img src=x onerror=&quot;bad&quot;&gt;&amp;'));
});

test('app exclusive: HTML, service worker and diagnostics use the same new shell assets',()=>{
  const html=fs.readFileSync(new URL('../listen/index.html',import.meta.url),'utf8');
  const sw=fs.readFileSync(new URL('../listen/sw.js',import.meta.url),'utf8');
  const appVersion=source.match(/const APP_VERSION='([^']+)'/)[1];
  assert.equal(appVersion,'station-11');
  for(const asset of html.matchAll(/\.\/(?:app\.js|room\.css)\?v=[^"']+/g))assert(sw.includes(asset[0]),asset[0]);
  assert(html.includes(`./app.js?v=${appVersion}`));
  assert(sw.includes("const CACHE='gfv-room-shell-v16'"));
});
