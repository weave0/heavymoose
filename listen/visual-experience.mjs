import {watchCatalog} from './watch-catalog.mjs';
import {worlds,worldById,drawWorld,visualFrameState,visualLabel} from './visual-worlds.mjs';
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{11}$/.test(id);
const trackIdOk=id=>typeof id==='string'&&/^[a-z0-9-]{1,120}$/.test(id);
const videoUrl=id=>'https://www.youtube.com/watch?v='+id;
const stamp=s=>Number.isFinite(s)&&s>=0?Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0'):'';
export function isFreshSnapshot(manifest=watchCatalog,now=Date.now()){const stamp=Date.parse(manifest.sourceUpdatedAt||manifest.statusCheckedAt||'');return Number.isFinite(stamp)&&now>=stamp-86400000&&now-stamp<29*86400000;}
export const isEmbedEligible=(v,manifest=watchCatalog,now=Date.now())=>isFreshSnapshot(manifest,now)&&isFreshSnapshot({sourceUpdatedAt:manifest.statusCheckedAt},now)&&!!v&&validId(v.id)&&v.availability==='public-verified'&&v.embeddable===true&&v.madeForKids===false;
export function createWatchIndex(manifest=watchCatalog){
  const videos=manifest.videos.filter(v=>validId(v.id)&&v.availability!=='unavailable').slice().sort((a,b)=>(Date.parse(b.publishedAt)||0)-(Date.parse(a.publishedAt)||0));
  const byId=new Map(videos.map(v=>[v.id,v]));
  const byTrack=new Map();
  for(const v of videos)if(trackIdOk(v.trackId)&&(!byTrack.has(v.trackId)||v.connection==='editorial'))byTrack.set(v.trackId,v);
  const collections={latest:'Recently added',official:'Official music videos',unlinked:'Videos without linked audio',linked:'Songs on screen',all:'All channel uploads'};
  const list=(kind='all',query='')=>{
    if(!isFreshSnapshot(manifest))return [];
    const terms=searchWords(query);
    return videos.filter(v=>(kind!=='official'||v.officialPlaylist)&&(kind!=='unlinked'||!v.trackId)&&(kind!=='linked'||v.trackId)&&terms.every(term=>searchWords(v.title).join(' ').includes(term))).slice(0,kind==='latest'&&!terms.length?12:undefined);
  };
  return {manifest,videos,byId,byTrack,collections,list,featured:byId.get(manifest.featuredId)||videos[0]};
}
const searchWords=value=>String(value??'').normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
export const watch=createWatchIndex();
export function watchHref(kind='latest',query=''){
  const collection=Object.hasOwn(watch.collections,kind)?kind:'latest',p=new URLSearchParams({collection});
  if(String(query).trim())p.set('q',String(query).slice(0,120).trim());
  return '#watch?'+p.toString();
}
export function relatedVideos(video,tracks){
  const album=tracks.get(video.trackId)?.albumId;
  const score=v=>(album&&tracks.get(v.trackId)?.albumId===album?4:0)+(v.officialPlaylist===video.officialPlaylist?2:0)+(v.trackId?1:0);
  return watch.videos.filter(v=>v.id!==video.id).sort((a,b)=>score(b)-score(a)).slice(0,6);
}
const published=v=>{const t=Date.parse(v.publishedAt);return Number.isFinite(t)?new Intl.DateTimeFormat('en-US',{month:'short',year:'numeric',timeZone:'UTC'}).format(t):'';};
const thumb=v=>typeof v.thumbnail==='string'&&v.thumbnail.startsWith('https://i.ytimg.com/vi/'+v.id+'/')?v.thumbnail:'https://i.ytimg.com/vi/'+v.id+'/hqdefault.jpg';
function card(v){return '<article class="watch-card"><a href="#watch/'+escape(v.id)+'"><div class="watch-thumb"><img src="'+escape(thumb(v))+'" alt="" loading="lazy" decoding="async" width="320" height="180"><span class="watch-duration" aria-label="Duration '+escape(stamp(v.seconds))+'">'+escape(stamp(v.seconds))+'</span></div><h3>'+escape(v.title)+'</h3><p>'+escape(published(v))+(v.trackId?' · Related song':'')+(!isEmbedEligible(v)?' · Opens on YouTube':'')+'</p></a></article>';}
export const watchCards=videos=>'<div class="watch-grid">'+videos.map(card).join('')+'</div>';
export function watchLink(trackId){const v=isFreshSnapshot()?watch.byTrack.get(trackId):null;return v?'<a class="track-video-link" href="#watch/'+escape(v.id)+'">'+(v.connection==='editorial'?'Watch video':'Related video')+' ↗</a>':'';}
export function renderWatchResults(kind,query=''){
  const videos=watch.list(kind,query);
  return '<div class="section-heading"><h2>'+escape(query.trim()&&kind==='latest'?'Search results':watch.collections[kind]||watch.collections.latest)+'</h2><span class="watch-result-count" role="status">'+videos.length+' '+(videos.length===1?'video':'videos')+'</span></div>'+(videos.length?watchCards(videos):'<div class="watch-empty"><h3>No matching productions</h3><p>Try a different title, or clear your search.</p></div>');
}
export function renderWatch(id,collection,tracks,albums,query=''){
  if(!isFreshSnapshot())return '<h1 class="page-title">Watch catalog is being refreshed.</h1><p class="intro">Explore the latest official releases directly on the Heavy Moose channel.</p><a class="primary" data-watch-external href="https://www.youtube.com/@HeavyMoose" target="_blank" rel="noopener">Open YouTube ↗</a>';
  if(id){
    const v=watch.byId.get(id);
    if(!v)return '<h1 class="page-title">Video unavailable.</h1><p class="intro">This production is not in the approved public snapshot.</p><a class="secondary" href="#watch">Back to Watch</a>';
    const t=tracks.get(v.trackId),a=t&&albums.get(t.albumId);
    const related=relatedVideos(v,tracks);
    return '<article class="watch-detail"><a class="eyebrow" href="#watch">← WATCH / ALL PRODUCTIONS</a><div class="watch-title"><span class="eyebrow">HEAVY MOOSE / CINEMA</span><h1 class="page-title">'+escape(v.title)+'</h1><p class="intro">'+escape([stamp(v.seconds),published(v)].filter(Boolean).join(' · '))+' · Official Heavy Moose channel</p></div><div class="cinema-stage" id="cinema-stage"><img id="cinema-poster" src="'+escape(thumb(v))+'" alt="'+escape(v.title)+' — official YouTube thumbnail" width="640" height="360"></div><div class="cinema-actions">'+(isEmbedEligible(v)?'<button class="primary" data-watch-load="'+v.id+'">▶ &nbsp; Open in Cinema</button><button class="secondary" data-watch-close hidden>Close video</button>':'<p class="cinema-note">This production currently opens on YouTube.</p>')+'<a class="secondary" data-watch-external href="'+videoUrl(v.id)+'" target="_blank" rel="noopener">Watch on YouTube ↗</a><a class="secondary" href="#discover">Return to listening</a></div><p class="cinema-note">Opening a player pauses your music without clearing your queue. Resume from the music controls whenever you choose. YouTube playback uses its own controls and privacy terms.</p>'+(a?'<section class="watch-connection"><span class="eyebrow">'+(v.connection==='editorial'?'FROM THE ALBUM':'RELATED SONG / TITLE MATCH')+'</span><h2>'+escape(t.title)+'</h2><p>'+escape(a.title)+(v.connection==='title-match'?' · Video and audio versions may differ.':'')+'</p><a class="secondary" href="#album/'+escape(a.id)+'">Explore the album ↗</a></section>':'')+'<div class="section-heading"><h2>More to watch</h2><a href="#watch?collection=all">All videos ↗</a></div>'+watchCards(related)+'</article>';
  }
  const kind=Object.hasOwn(watch.collections,collection)?collection:'latest';
  const v=watch.featured;
  const hero=v?'<section class="watch-hero"><div class="watch-hero-media"><img src="'+escape(thumb(v))+'" alt="'+escape(v.title)+' — official YouTube thumbnail" width="640" height="360"></div><div class="watch-hero-copy"><span class="tag">FEATURED PRODUCTION / HEAVY MOOSE</span><h2>'+escape(v.title)+'</h2><p>See the music from a different perspective.</p><a class="primary" href="#watch/'+v.id+'">Explore video ↗</a></div></section>':'';
  const filters=Object.entries(watch.collections).map(([key,label])=>'<a class="pill '+(key===kind?'active':'')+'" '+(key===kind?'aria-current="page" ':'')+'data-watch-collection="'+key+'" href="'+escape(watchHref(key,query))+'">'+label+'</a>').join('');
  return '<span class="eyebrow">AFTER DARK / OFFICIAL HEAVY MOOSE VIDEO LIBRARY</span><h1 class="page-title">See the sound.</h1><p class="intro">'+watch.videos.length+' public channel productions from the verified catalog snapshot. No video loads until you choose one.</p>'+hero+'<section class="watch-browser" aria-label="Browse productions"><label class="watch-search"><span>Find a production</span><input type="search" maxlength="120" data-watch-search data-collection="'+kind+'" placeholder="Search video titles" value="'+escape(query)+'" autocomplete="off"></label><nav class="pills" aria-label="Video collections">'+filters+'</nav><div data-watch-results>'+renderWatchResults(kind,query)+'</div></section>'+'<p class="cinema-note"><a href="https://www.youtube.com/@HeavyMoose" target="_blank" rel="noopener" data-watch-external>Official Heavy Moose channel ↗</a></p>';
}
export function renderVisual(){
  const options=worlds.map(w=>'<option value="'+w.id+'">'+escape(w.name)+'</option>').join('');
  return '<section class="visual-page"><span class="eyebrow">AFTER DARK / VISUAL LISTENING</span><h1 class="page-title">Enter the frequency.</h1><p class="intro">Choose a world, then let your music illuminate the room.</p><div class="viz-stage" id="viz-stage" data-world="after-dark" data-visual-state="still"><canvas id="viz-canvas" aria-hidden="true"></canvas><div class="viz-top"><label class="viz-world-picker"><span>VISUAL WORLD</span><select data-viz-world aria-label="Visual world">'+options+'</select></label><button type="button" class="secondary" data-viz-fullscreen>Full screen ↗</button></div><div class="viz-center"><img id="viz-art" alt="" width="240" height="240" hidden><h2 id="viz-title">Choose a song</h2><p id="viz-album">Your music becomes the atmosphere.</p><p id="viz-world-caption" class="viz-world-caption">Midnight violet. Neon architecture.</p><p id="viz-source" class="viz-source">Ambient motion · not beat-synchronized</p></div><div class="viz-controls"><div class="viz-transport" role="group" aria-label="Music controls"><button type="button" class="secondary" data-viz-transport="previous" aria-label="Previous track">Ⅰ◀</button><button type="button" class="primary" data-viz-transport="play" aria-label="Play">▶ Play</button><button type="button" class="secondary" data-viz-transport="next" aria-label="Next track">▶Ⅰ</button></div><div class="viz-bottom"><button class="secondary" data-viz-mode="living" aria-pressed="true">Living art</button><button class="secondary" data-viz-mode="nebula" aria-pressed="false">Nebula</button><button class="secondary" data-viz-mode="spectrum" aria-pressed="false">Spectrum</button><button class="secondary" data-viz-mode="artwork" aria-pressed="false">Still art</button><button class="secondary" data-viz-motion aria-pressed="true">Motion on</button></div></div></div><div class="quick-buttons"><a class="secondary" href="#discover">Choose music</a><a class="secondary" href="#watch">Explore videos ↗</a></div><p class="cinema-note">Worlds are lightweight, generated visual environments; your original album artwork stays intact. Motion stops while playback is paused or this page is hidden. With verified track data, lighting follows recorded intensity; otherwise it is ambient.</p></section>';
}
export function decodeFeatures(data,id,sha){
  if(!data||data.schemaVersion!==1||data.trackId!==id||data.sourceSha256!==sha||!Number.isInteger(data.stepMs)||data.stepMs<100||data.stepMs>1000||typeof data.frames!=='string'||data.frames.length>180000)return null;
  try{const bytes=Uint8Array.from(atob(data.frames),c=>c.charCodeAt(0));if(!bytes.length||bytes.length%3!==0)return null;return {bytes,stepMs:data.stepMs};}catch{return null;}
}
export function sampleFeatures(features,time){
  if(!features)return null;
  time=Number.isFinite(time)?Math.max(0,time):0;
  const n=features.bytes.length/3,i=Math.max(0,Math.min(n-1,Math.floor(Math.max(0,time)*1000/features.stepMs))),j=Math.min(n-1,i+1),f=Math.max(0,Math.min(1,time*1000/features.stepMs-i));
  return [0,1,2].map(k=>(features.bytes[i*3+k]*(1-f)+features.bytes[j*3+k]*f)/255);
}
// Read-only visual controller: no Web Audio graph, no media writes, no audio fetch, no timers off-page.
export function createVisualizer(audio,getTrack){
  let stage=null,canvas=null,ctx=null,raf=0,lastFrame=0,mode='living',world='after-dark',motion=true,track=null,features=null,indexPromise=null,controller=null,generation=0,attempted=false;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  function cancel(){if(raf)cancelAnimationFrame(raf);raf=0;}
  function frameState(){return visualFrameState({motion,reduced:reduced.matches,hidden:document.hidden,paused:audio.paused,ended:audio.ended,mode,hasCanvas:!!ctx});}
  function isMoving(){return !!stage&&frameState().animate;}
  function draw(){
    if(!canvas||!ctx||document.hidden)return;
    const rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return;
    const ratio=Math.min(devicePixelRatio||1,1.5,1280/rect.width,900/rect.height),w=Math.max(1,Math.round(rect.width*ratio)),h=Math.max(1,Math.round(rect.height*ratio));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    const {staticMode}=frameState(),seconds=staticMode?0:(Number.isFinite(audio.currentTime)?Math.max(0,audio.currentTime):0);
    const levels=staticMode?[.25,.25,.25]:(sampleFeatures(features,seconds)||[.43+.15*Math.sin(seconds*.57),.42+.19*Math.sin(seconds*.83+1),.36+.16*Math.cos(seconds*.71+2)]);
    drawWorld(ctx,w,h,{world,seconds,levels,mode:staticMode?'artwork':mode});
  }
  function tick(now){raf=0;if(!isMoving())return;if(now-lastFrame>=33){lastFrame=now;draw();}raf=requestAnimationFrame(tick);}
  function syncMotion(){
    if(!stage)return;
    const state=frameState();stage.dataset.world=world;stage.dataset.visualState=state.animate?'moving':'still';
    const picker=stage.querySelector('[data-viz-world]');if(picker)picker.value=world;
    const caption=stage.querySelector('#viz-world-caption');if(caption)caption.textContent=worldById(world).description;
    const label=stage.querySelector('#viz-source');if(label)label.textContent=visualLabel({staticMode:state.staticMode,features,track,hasCanvas:!!ctx});
    const b=stage.querySelector('[data-viz-motion]');if(b){b.disabled=reduced.matches||!ctx;b.setAttribute('aria-pressed',String(motion&&!reduced.matches&&!!ctx));b.textContent=reduced.matches?'Reduced motion':!ctx?'Still graphics':motion?'Motion on':'Motion off';}
    stage.querySelectorAll('[data-viz-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.vizMode===mode)));
    if(!document.hidden&&!state.staticMode&&track&&!attempted){attempted=true;load(track,generation);}
    if(isMoving()){if(!raf){draw();raf=requestAnimationFrame(tick);}}else{cancel();draw();}
  }
  async function load(id,g){
    if(!id||!trackIdOk(id))return;
    try{
      indexPromise??=fetch('./visual-data/index.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('No visual index');return r.json();}).then(x=>x?.schemaVersion===1&&x.tracks&&typeof x.tracks==='object'?x.tracks:{}).catch(()=>{indexPromise=null;return {};});
      const index=await indexPromise,sha=index[id];if(!stage||g!==generation||typeof sha!=='string'||!/^[a-f0-9]{64}$/.test(sha))return;
      controller=new AbortController();const res=await fetch('./visual-data/'+id+'.json',{signal:controller.signal,cache:'no-cache'});if(!res.ok)return;const data=await res.json();
      if(!stage||g!==generation)return;features=decodeFeatures(data,id,sha);syncMotion();
    }catch{}
  }
  function update(){
    if(!stage)return;const t=getTrack(),id=t?.id||null;
    if(track!==id){track=id;features=null;attempted=false;generation++;controller?.abort();controller=null;const art=stage.querySelector('#viz-art');art.hidden=!t?.cover;if(t?.cover)art.src=t.cover;else art.removeAttribute('src');stage.querySelector('#viz-title').textContent=t?.title||'Choose a song';stage.querySelector('#viz-album').textContent=t?.album||'Your music becomes the atmosphere.';stage.querySelector('#viz-source').textContent='Ambient motion · not beat-synchronized';}
    syncMotion();
  }
  function fullscreenLabel(){const b=stage?.querySelector('[data-viz-fullscreen]');if(b)b.textContent=document.fullscreenElement===stage?'Exit full screen':'Full screen ↗';if(stage)draw();}
  function mount(el){unmount();if(!el)return;stage=el;canvas=stage.querySelector('canvas');try{ctx=canvas?.getContext('2d');}catch{ctx=null;}track=undefined;window.addEventListener('resize',draw);document.addEventListener('fullscreenchange',fullscreenLabel);reduced.addEventListener?.('change',syncMotion);update();}
  function unmount(){if(!stage)return;generation++;controller?.abort();controller=null;cancel();window.removeEventListener('resize',draw);document.removeEventListener('fullscreenchange',fullscreenLabel);reduced.removeEventListener?.('change',syncMotion);if(document.fullscreenElement===stage)document.exitFullscreen?.().catch(()=>{});stage=null;canvas=null;ctx=null;track=null;features=null;}
  async function fullscreen(){if(!stage)return false;try{if(document.fullscreenElement===stage)await document.exitFullscreen();else if(stage.requestFullscreen)await stage.requestFullscreen();else return false;return true;}catch{return false;}}
  return {mount,unmount,update,fullscreen,setMode(value){if(['living','nebula','spectrum','artwork'].includes(value))mode=value;syncMotion();},setWorld(value){world=worldById(value).id;syncMotion();},toggleMotion(){if(!reduced.matches)motion=!motion;syncMotion();}};
}
