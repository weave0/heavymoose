import {setupRoom} from './room-tools.mjs';
let roomTools;
import {watch,watchCards,watchLink,renderWatch,renderWatchResults,watchHref,renderVisual,createVisualizer,isEmbedEligible,isFreshSnapshot} from './visual-experience.mjs';
import {createDiagnostics} from './diagnostics.mjs';
import {restore,nextId,searchCatalog,enqueueNext,moveInQueue,extendQueue,catalogRelease,reconcileRelease,libraryIds} from './player.mjs';
import {createLibraryBackup,mergeLibraryBackup} from './library-backup.mjs';
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const audio=$('#audio'), main=$('#content');
const storageKey='gfv-listening-room-v1';
let catalog, state, artists, albums, tracks, timer, installPrompt, savingFailed=false, sourceGeneration=0;
let history=[],plannedNext=null,lastCatalogCheck=0;
const APP_VERSION='station-12';
let cinema=null;
const visualizer=createVisualizer(audio,()=>{const t=tracks?.get(state?.current),a=t&&albums?.get(t.albumId);return t?{id:t.id,title:t.title,album:a?.title,cover:a?.cover}:null;});
const AUDIO_ACTIONS=['play','pause','stop','nexttrack','previoustrack','seekto','seekbackward','seekforward'];
function audioMediaHandlers(enabled){
  if(!('mediaSession'in navigator))return;
  const handlers={play:()=>userPlay('media-session'),pause:()=>userPause('media-session'),stop:()=>userStop('media-session'),nexttrack:()=>userSkip(1,'media-session'),previoustrack:()=>userSkip(-1,'media-session'),seekto:d=>userSeek(d.seekTime,'media-session'),seekbackward:d=>userSeek((recovery?recovery.position:audio.currentTime)-(d.seekOffset||10),'media-session'),seekforward:d=>userSeek((recovery?recovery.position:audio.currentTime)+(d.seekOffset||10),'media-session')};
  for(const action of AUDIO_ACTIONS)try{navigator.mediaSession.setActionHandler(action,enabled?(d=>{if(!cinema)handlers[action](d);}):null);}catch{}
}
function releaseVideo(){
  if(!cinema)return;
  const c=cinema;cinema=null;c.frame.remove();if(c.poster.isConnected)c.poster.hidden=false;if(c.button.isConnected)c.button.hidden=false;if(c.close?.isConnected)c.close.hidden=true;
  audioMediaHandlers(true);if('mediaSession'in navigator){try{navigator.mediaSession.playbackState='paused';if(state?.current)updateMediaMetadata(tracks.get(state.current));else navigator.mediaSession.metadata=null;}catch{}}
}
function openVideo(id,button){
  const v=watch.byId.get(id),stage=$('#cinema-stage'),poster=$('#cinema-poster');
  if(!isEmbedEligible(v)||!stage||!poster||document.hidden)return;
  releaseVideo();userPause('video');audioMediaHandlers(false);
  if('mediaSession'in navigator){try{navigator.mediaSession.metadata=null;navigator.mediaSession.playbackState='none';navigator.mediaSession.setPositionState?.();}catch{}}
  const frame=document.createElement('iframe');frame.src='https://www.youtube-nocookie.com/embed/'+id+'?autoplay=0&playsinline=1';frame.title=v.title+' — YouTube player';frame.allow='encrypted-media; fullscreen';frame.allowFullscreen=true;frame.referrerPolicy='strict-origin-when-cross-origin';frame.className='cinema-frame';
  const close=$('[data-watch-close]');cinema={frame,poster,button,close};poster.hidden=true;button.hidden=true;if(close)close.hidden=false;stage.append(frame);
  frame.focus();
}

// --- Playback intent -------------------------------------------------------------------------
// `intent` is what the listener asked for ('playing' | 'paused' | 'stopped'). Only explicit commands
// (buttons, Media Session actions, choosing music) change it; browser-generated pause events around
// a natural ending, a source change or a network error never do. `playToken` increases with every
// superseding command, so any delayed recovery or late play() promise from an older request can
// detect that it is stale and do nothing.
let intent='paused',playToken=0,recovery=null,internalPause=0,lastGoodTime=0;
const RETRY_DELAYS=[1000,2500,5000,10000];
const diagnostics=createDiagnostics({storage:(()=>{try{return localStorage;}catch{return null;}})()});
function diag(type,data={}){
  if(!diagnostics.enabled)return;
  diagnostics.record(type,{...data,desired:intent,track:state?.current||null,queue:state?.queueSource||null,
    el:{paused:audio.paused,ended:audio.ended,ready:audio.readyState,net:audio.networkState,t:audio.currentTime,err:audio.error?audio.error.code:0}});
}
function cancelRecovery(reason){
  if(!recovery)return;
  clearTimeout(recovery.timer);diag('retry-cancelled',{reason,attempt:recovery.attempt});recovery=null;
}
function supersede(reason){playToken++;cancelRecovery(reason);}
function pauseElement(){if(!audio.paused){internalPause=1;audio.pause();}}
function userPlay(source){
  releaseVideo();
  diag('cmd',{cmd:'play',source});
  if(recovery && recovery.id===state.current){intent='playing';clearTimeout(recovery.timer);attemptRecovery(recovery.token,'user-play');syncPlayer();return;}
  if(!state.current){startList(state.queue.length?state.queue:allIds(),{source:state.queue.length?(state.queueSource||'list'):'all'});return;}
  playTrack(state.current);
}
function userPause(source){
  diag('cmd',{cmd:'pause',source});
  intent='paused';supersede('pause');pauseElement();
  if('mediaSession'in navigator)navigator.mediaSession.playbackState='paused';
  persist();syncPlayer();
}
function userStop(source){
  diag('cmd',{cmd:'stop',source});
  intent='stopped';supersede('stop');pauseElement();
  try{if(audio.readyState>0)audio.currentTime=0;}catch{}
  state.time=0;lastGoodTime=0;
  if('mediaSession'in navigator)navigator.mediaSession.playbackState='paused';
  persist();syncPlayer();
}
function userSkip(direction,source){releaseVideo();diag('cmd',{cmd:direction>0?'next':'previous',source});skip(direction);}
function userSeek(seconds,source){
  if(!Number.isFinite(seconds))return;
  diag('cmd',{cmd:'seek',source,to:seconds});
  const target=Math.max(0,Number.isFinite(audio.duration)?Math.min(audio.duration,seconds):seconds);
  // A seek during recovery moves the recovery target; an older retry cannot put it back.
  if(recovery && recovery.id===state.current)recovery.position=target;
  lastGoodTime=target;state.time=target;
  try{if(audio.readyState>0&&!audio.error)audio.currentTime=target;}catch{}
  setMediaPosition();persist();
}
function scheduleRecovery(){
  const id=state.current;
  if(!id||!tracks.has(id))return;
  if(!recovery||recovery.id!==id)recovery={token:playToken,id,position:lastGoodTime,attempt:0,timer:null};
  recovery.attempt++;
  if(recovery.attempt>RETRY_DELAYS.length){
    const r=recovery;recovery=null;intent='paused';state.time=r.position;persist();
    diag('retry-exhausted',{attempts:r.attempt-1,at:r.position});
    if('mediaSession'in navigator)navigator.mediaSession.playbackState='paused';
    toast('Connection lost during “'+(tracks.get(id)?.title||'this song')+'”. Tap Play to resume at '+time(r.position)+'.');
    syncPlayer();return;
  }
  const delay=RETRY_DELAYS[recovery.attempt-1],token=recovery.token;
  recovery.timer=setTimeout(()=>attemptRecovery(token,'timer'),delay);
  diag('retry-scheduled',{attempt:recovery.attempt,delayMs:delay,at:recovery.position,online:navigator.onLine});
  syncPlayer();
}
// Reload the same recording and resume at the intended position, only if nothing superseded it.
function attemptRecovery(token,why){
  const r=recovery;
  if(!r||r.token!==token||token!==playToken||intent!=='playing'||state.current!==r.id||!tracks.has(r.id)){diag('retry-stale-ignored',{why});return;}
  r.timer=null;diag('retry-attempt',{attempt:r.attempt,why,at:r.position});
  const t=tracks.get(r.id);
  if(!audio.paused)internalPause=1;
  audio.src=t.src;sourceGeneration++;
  const generation=sourceGeneration;
  audio.addEventListener('loadedmetadata',()=>{
    // Read the target now (not when scheduled): a seek made while waiting wins.
    if(generation===sourceGeneration&&recovery&&recovery.token===playToken&&recovery.id===r.id){
      const at=recovery.position;if(at>0&&at<audio.duration)audio.currentTime=at;
    }
  },{once:true});
  audio.play().catch(e=>{if(e.name==='NotAllowedError'&&token===playToken){cancelRecovery('not-allowed');intent='paused';syncPlayer();}});
}
const time=s=>Number.isFinite(s)?`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`:'0:00';
const toast=message=>{ $('#notice').textContent=message;$('#notice').classList.add('show');clearTimeout(timer);timer=setTimeout(()=>$('#notice').classList.remove('show'),4500); };
function persist(){try{localStorage.setItem(storageKey,JSON.stringify(state));}catch{if(!savingFailed){toast('Device storage is unavailable. Your changes will last for this visit.');savingFailed=true;}}}
function readStorage(){try{return localStorage.getItem(storageKey);}catch{return null;}}
function allIds(){return libraryIds(catalog);}
function syncPlayer(){
  const t=tracks.get(state.current), a=t&&albums.get(t.albumId);
  const title=t?.title||'Find your next frequency';
  const artist=t?(artists.get(t.artistId)?.name||'Unknown artist')+' · '+(a?.title||''):'Choose a song to start listening';
  const cover=a?.cover||'./assets/images/releases/floor-witness.jpg';
  const liked=!!t&&state.likes.includes(t.id);
  $('#now-title').textContent=$('#full-title').textContent=title;
  $('#now-artist').textContent=$('#full-artist').textContent=artist;
  $('#now-art').src=$('#full-art').src=cover;
  for(const button of ['#now-like','#full-like']){
    const b=$(button);b.disabled=!t;b.textContent=liked?'♥':'♡';b.setAttribute('aria-pressed',String(liked));b.setAttribute('aria-label',liked?'Remove from liked songs':'Add to liked songs');b.title=liked?'Unlike song':'Like song';
  }
  for(const id of ['#shuffle','#full-shuffle'])$(id).setAttribute('aria-pressed',String(state.shuffle));
  for(const id of ['#repeat','#full-repeat']){
    const b=$(id);b.setAttribute('aria-pressed',String(state.repeat!=='off'));b.setAttribute('aria-label','Repeat '+state.repeat);b.textContent=state.repeat==='one'?'↻¹':'↻';
  }
  for(const id of ['#play','#full-play']){
    const on=intent==='playing';const b=$(id);b.textContent=on?'Ⅱ':'▶';b.setAttribute('aria-label',on?(recovery?'Pause (reconnecting)':'Pause'):'Play');
  }
  const vizPlay=$('[data-viz-transport="play"]');if(vizPlay){const on=intent==='playing';vizPlay.textContent=on?'Ⅱ Pause':'▶ Play';vizPlay.setAttribute('aria-label',on?(recovery?'Pause (reconnecting)':'Pause'):'Play');}
  $('#like-count').textContent=state.likes.length;
  document.querySelectorAll('[data-like]').forEach(b=>{
    const yes=state.likes.includes(b.dataset.like);b.textContent=yes?'♥':'♡';
    b.setAttribute('aria-pressed',String(yes));b.setAttribute('aria-label',(yes?'Unlike ':'Like ')+(tracks.get(b.dataset.like)?.title||'song'));
  });
  document.querySelectorAll('tr[data-track]').forEach(row=>row.classList.toggle('current',row.dataset.track===state.current));
  const link=$('#full-watch');if(link){const v=isFreshSnapshot()?watch.byTrack.get(state.current):null;link.hidden=!v;if(v){link.href='#watch/'+v.id;link.textContent=v.connection==='editorial'?'Watch video ↗':'Related video ↗';}}
  visualizer.update();
}
function pushRecent(id){state.recent=[id,...state.recent.filter(x=>x!==id)].slice(0,30);}
async function playTrack(id, queue=null, record=true, source='list'){
  const t=tracks.get(id);if(!t)return;
  releaseVideo();supersede('new-request');intent='playing';const token=playToken;
  if(record && state.current && state.current!==id)history.push(state.current);
  if(queue){state.queue=[...new Set(queue.filter(x=>tracks.has(x)))];state.upNext=[];state.shuffleSeen=[];state.queueSource=source;}
  if(!state.queue.includes(id))state.queue.push(id);
  if(state.shuffle){
    if(state.queue.length>0 && state.queue.every(x=>state.shuffleSeen.includes(x)) && state.repeat==='all' && !queue)state.shuffleSeen=[id];
    else if(!state.shuffleSeen.includes(id))state.shuffleSeen.push(id);
  }
  state.upNext=state.upNext.filter(x=>x!==id);
  pushRecent(id);
  if(state.current===id && audio.error){
    // Same recording after a failed load: reload it and resume where it stopped.
    const at=lastGoodTime||state.time||0;audio.src=t.src;sourceGeneration++;const g=sourceGeneration;
    audio.addEventListener('loadedmetadata',()=>{if(g===sourceGeneration&&token===playToken&&at>0&&at<audio.duration)audio.currentTime=at;},{once:true});
  }else if(state.current!==id || !audio.getAttribute('src')){
    if(!audio.paused)internalPause=1;
    state.current=id;state.time=0;lastGoodTime=0;audio.src=t.src;sourceGeneration++;plannedNext=null;
  }
  const generation=sourceGeneration;
  // Request playback immediately on the same, already user-activated element. Metadata and UI
  // updates must not delay or prevent the request during a background track handoff.
  const starting=audio.play();
  updateMediaMetadata(t);
  if('mediaSession' in navigator)navigator.mediaSession.playbackState='playing';
  persist();syncPlayer();
  diag('play-request',{id});
  try{await starting;}catch(e){
    // Ignore completions of superseded requests: they must not overwrite newer state.
    if(token===playToken && generation===sourceGeneration && e.name!=='AbortError' && !audio.error){
      intent='paused';
      if('mediaSession' in navigator)navigator.mediaSession.playbackState='paused';
      toast('Playback could not start. Tap play to retry, or check your connection.');
    }
  }
  syncPlayer();
}
function updateMediaMetadata(t){
  if(!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined' || !t)return;
  const cover=new URL(albums.get(t.albumId)?.cover||'./icon-512.png',location.href).href;
  try{navigator.mediaSession.metadata=new MediaMetadata({title:t.title,artist:artists.get(t.artistId)?.name||'',album:albums.get(t.albumId)?.title||'',artwork:[{src:cover,sizes:'512x512'}]});}catch{}
}
// Pick the next song a little before the current one ends, so the 'ended' advance needs no extra
// work. The plan is reused only if nothing about the queue changed since it was made.
// No audio is fetched ahead of time: a measured cancelled-range "prewarm" received 0 body bytes and
// did not shorten start times (docs/listening-room-release.md, "Prewarm measurement").
function planKey(){return [state.current,state.shuffle,state.repeat,state.continuous,state.upNext[0]||'',state.queue.length,state.queueSource||''].join('|');}
function planNext(){
  let id=nextId(state,1,true);
  if(!id && state.continuous && state.repeat==='off'){const ext=extendQueue(state.queue,allIds());if(ext.length>state.queue.length)id=nextId({...state,queue:ext},1,true);}
  plannedNext=id&&id!==state.current?{id,key:planKey()}:null;
}
function startList(ids,{shuffle=false,source='list'}={}){
  const list=ids.filter(id=>tracks.has(id));
  if(!list.length){toast('No playable recordings in this collection yet.');return;}
  state.shuffle=shuffle;state.shuffleSeen=[];state.upNext=[];
  history=[];
  const first=shuffle?list[Math.floor(Math.random()*list.length)]:list[0];
  playTrack(first,list,true,source);
}
function shuffleAll(){state.repeat='all';startList(allIds(),{shuffle:true,source:'all'});toast('Nonstop Shuffle All: no song repeats before the next cycle.');}
function toggleLike(id){if(!tracks.has(id))return;state.likes=state.likes.includes(id)?state.likes.filter(x=>x!==id):[...state.likes,id];persist();syncPlayer();if(location.hash==='#likes')render();}
function skip(direction=1,ended=false){
  if(ended)roomTools?.reset();
  if(direction<0 && audio.currentTime>3){audio.currentTime=0;return;}
  if(direction<0 && history.length){playTrack(history.pop(),null,false);return;}
  let id=null;
  if(ended && direction>0 && plannedNext && plannedNext.key===planKey() && tracks.has(plannedNext.id))id=plannedNext.id;
  if(id && !state.queue.includes(id)){const extended=extendQueue(state.queue,allIds());if(extended.includes(id)){state.queue=extended;state.queueSource='all';}else id=null;}
  if(!id)id=nextId(state,direction,ended);
  if(!id && direction>0 && state.continuous && state.repeat==='off'){
    const extended=extendQueue(state.queue,allIds());
    if(extended.length>state.queue.length){state.queue=extended;state.queueSource='all';id=nextId(state,direction,ended);}
  }
  plannedNext=null;
  if(id){if(id===state.current)audio.currentTime=0;playTrack(id);}
  else{intent='paused';supersede('queue-finished');pauseElement();if('mediaSession'in navigator)navigator.mediaSession.playbackState='paused';if(ended){state.time=0;audio.currentTime=0;persist();}syncPlayer();}
}
function exclusiveBadge(a){return a.appExclusive===true?'<span class="badge app-exclusive">APP EXCLUSIVE</span>':'';}
function brandHero(){return '<section class="brand-hero" aria-label="Heavy Moose"><picture><source media="(max-width:700px)" srcset="./brand/heavy-moose-cinema-640.webp" width="640" height="360"><img src="./brand/heavy-moose-cinema-1024.webp" width="1024" height="576" alt="Heavy Moose. Music, videos, cinema." decoding="async" fetchpriority="high"></picture></section>';}
function firstExclusiveFeature(){
  const a=catalog.albums.find(a=>a.appExclusive===true&&a.exclusiveReleaseNumber===1&&a.tracks.length);
  if(!a)return '';
  return `<section class="exclusive-feature" aria-labelledby="first-exclusive-title"><a class="exclusive-art" href="#album/${esc(a.id)}" aria-label="Explore ${esc(a.title)}"><img src="${esc(a.cover)}" alt="${esc(a.title)} cover" width="180" height="180"></a><div class="exclusive-copy"><span class="eyebrow">FIRST APP-EXCLUSIVE ALBUM</span><h2 id="first-exclusive-title">${esc(a.title)}</h2><p>${a.tracks.length} songs. Available here in the Heavy Moose Listening Room.</p><div class="quick-buttons"><button class="primary" data-start="${esc(a.id)}">▶ &nbsp; Play the album</button><a class="exclusive-link" href="#album/${esc(a.id)}">Explore the album ↗</a></div></div></section>`;
}
function albumCard(a){return `<article class="album"><a class="art-link" href="#album/${esc(a.id)}"><img src="${esc(a.cover)}" alt="${esc(a.title)} cover" loading="lazy"><span class="art-arrow" aria-hidden="true">↗</span></a><h3><a href="#album/${esc(a.id)}">${esc(a.title)}</a></h3><p>${esc(artists.get(a.artistId).name)} · ${esc(a.year)}</p>${exclusiveBadge(a)}<span class="badge ${a.tracks.length?'':'pending'}">${a.tracks.length===a.expectedTracks?'FULL RELEASE':a.tracks.length?`${a.tracks.length} TRACKS AVAILABLE`:'CATALOG ONLY'}</span></article>`;}
function cards(list,all=false){return `<div class="grid ${all?'all-albums':''}">${list.map(albumCard).join('')}</div>`;}
function artistCard(a){return `<a class="artist-card" href="#artist/${esc(a.id)}"><img src="${esc(a.image)}" alt="" loading="lazy"><div><h3>${esc(a.name)}</h3><p>${catalog.albums.filter(x=>x.artistId===a.id).length} releases · ${catalog.tracks.filter(x=>x.artistId===a.id).length} songs available</p></div><span aria-hidden="true">↗</span></a>`;}
function songTable(ids,{queue=false}={}){
  if(!ids.length)return '<p class="empty">Nothing saved here yet. Play some music, like a song, or build a playlist.</p>';
  return `<table class="tracks"><thead><tr><th scope="col">#</th><th scope="col">SONG / ARTIST</th><th scope="col" class="album-column">RELEASE</th><th scope="col" class="actions-column">ACTIONS</th></tr></thead><tbody>${ids.map((id,i)=>{
    const t=tracks.get(id),a=t&&albums.get(t.albumId);
    if(!t||!a)return '';
    const actions=queue?
      `<button class="icon-button" data-up="${i}" aria-label="Move ${esc(t.title)} up" title="Move up" ${i===0?'disabled':''}>↑</button><button class="icon-button" data-down="${i}" aria-label="Move ${esc(t.title)} down" title="Move down" ${i===ids.length-1?'disabled':''}>↓</button><button class="icon-button" data-remove="${i}" aria-label="Remove ${esc(t.title)} from queue" title="Remove">×</button>`:
      `<button class="icon-button" data-next="${esc(id)}" aria-label="Play ${esc(t.title)} next" title="Play next">↳</button><button class="icon-button" data-add="${esc(id)}" aria-label="Add ${esc(t.title)} to queue" title="Add to queue">+</button><button class="icon-button" data-save="${esc(id)}" aria-label="Save ${esc(t.title)} to a playlist" title="Save to playlist">▦</button>`;
    return `<tr data-track="${esc(id)}"><td>${String(i+1).padStart(2,'0')}</td><td><button class="song-title" data-play="${esc(id)}">${esc(t.title)}${t.metadataStatus==='provisional'?'<span class="title-review" title="Release title or version awaiting verification"> · working title</span>':''}<small>${esc(artists.get(t.artistId)?.name||'Artist')}</small></button>${watchLink(t.id)}</td><td class="album-column"><a href="#album/${esc(a.id)}">${esc(a.title)}</a></td><td class="tools"><button class="icon-button heart" data-like="${esc(id)}" aria-label="Like ${esc(t.title)}" aria-pressed="false" title="Like song">♡</button>${actions}${t.downloadAllowed?`<a class="icon-button" href="${esc(t.src)}" download aria-label="Download ${esc(t.title)}">↓</a>`:''}</td></tr>`;
  }).join('')}</tbody></table>`;
}
function heading(title,detail='',link=''){return `<div class="section-heading"><h2>${esc(title)}</h2>${link?`<a href="${link}">${esc(detail)} ↗</a>`:`<p>${esc(detail)}</p>`}</div>`;}
function restrictedFeature(){
  const f=catalog.feature,a=albums.get(f.albumId);
  return `<section class="hero restricted-hero"><img src="${esc(a.cover)}" alt="${esc(a.title)} — Cosmic Moose Sentinel artwork"><div class="hero-copy"><span class="tag"><span class="live-dot"></span> HEAVY MOOSE / ${esc(f.label)}</span><h1>Restricted.<br><em>Still playing.</em></h1><p>${esc(f.statement)}</p><button class="primary" data-start="${esc(a.id)}">▶ &nbsp; Play the album</button><a class="text-link" href="#album/${esc(a.id)}">All nine songs ↗</a></div><div class="hero-bottom">THE FEATURED ALBUM<strong>${esc(a.title)}</strong></div></section><section class="restricted-video" aria-labelledby="restricted-video-title"><button class="video-facade" data-video="${esc(f.videoId)}" aria-label="Open Bat Attack video"><img src="https://i.ytimg.com/vi/${esc(f.videoId)}/hqdefault.jpg" alt="Bat Attack video thumbnail" loading="lazy"><span class="video-play" aria-hidden="true">▶</span></button><div class="restricted-video-copy"><span class="tag">RESTRICTED / THE VIDEO</span><h2 id="restricted-video-title">${esc(f.videoTitle)}</h2><p>The third track from ${esc(a.title)}. Explore the video, then get into the full record.</p><a href="https://www.youtube.com/watch?v=${esc(f.videoId)}" target="_blank" rel="noopener" data-watch-external>Watch on YouTube ↗</a><a href="https://goodflippinyikes.com/heavy-moose/distrokid" target="_blank" rel="noopener">The story behind Restricted ↗</a></div></section>`;
}
function render(){
  releaseVideo();visualizer.unmount();
  const q=$('#search').value.trim();
  const [route,id]=(location.hash.replace(/^#/,'')||'discover').split('?')[0].split('/');
  document.querySelectorAll('[data-view]').forEach(a=>{
    const active=a.dataset.view===route || (route==='album'&&a.dataset.view==='albums') ||
      (route==='artist'&&a.dataset.view==='artists') || (route==='playlist'&&a.dataset.view==='playlists');
    a.classList.toggle('active',active);if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  });
  if(q){
    const found=searchCatalog(catalog,q);
    main.innerHTML=`<h1 class="page-title">Find your frequency.</h1><p class="intro">Results for “${esc(q)}”</p>
      ${heading('Songs',found.tracks.length+' playable')}${songTable(found.tracks.map(t=>t.id))}
      ${heading('Releases',found.albums.length+' found')}${cards(found.albums,true)}${watch.list('all',q).length?heading('Videos',watch.list('all',q).length+' found')+watchCards(watch.list('all',q)):''} `;
  }else if(route==='watch'){
    const params=new URLSearchParams(location.hash.split('?')[1]||'');
    main.innerHTML=renderWatch(id,params.get('collection'),tracks,albums,(params.get('q')||'').slice(0,120));
  }else if(route==='visualize'){
    main.innerHTML=renderVisual();visualizer.mount(main.querySelector('#viz-stage'));
  }else if(route==='discover'){
    const available=catalog.albums.filter(a=>a.tracks.length);
    main.innerHTML=`${brandHero()}<section class="quick-start" aria-label="Start listening"><div><span class="eyebrow">YOUR MUSIC. YOUR MOVE.</span><h2>Stay in the music.</h2><p>${catalog.tracks.length} playable songs across the room. No account or subscription.</p></div><div class="quick-buttons"><button class="primary" data-shuffle-all>⤨ &nbsp; Shuffle everything</button><button class="secondary" data-start="all">▶ &nbsp; Play all songs</button><button class="secondary" data-resume>↻ &nbsp; Resume</button></div></section>
    ${firstExclusiveFeature()}<section class="experience-entry" aria-label="Explore Heavy Moose"><a href="#visualize"><span class="eyebrow">VISUAL LISTENING</span><strong>Enter the frequency.</strong><small>Moving artwork and neon environments ↗</small></a><a href="#watch"><span class="eyebrow">WATCH / CINEMA</span><strong>See the sound.</strong><small>Official Heavy Moose productions ↗</small></a></section>${restrictedFeature()}${heading('Stay for the whole record.','Browse all releases','#albums')}${cards(available.slice(0,4))}
    ${heading('Different artists. Shared instinct.','Explore the roster','#artists')}
    <div class="artist-strip">${catalog.artists.map(artistCard).join('')}</div>
    ${heading('Fresh in the catalog.','Audio availability shown on each release')}${cards(catalog.albums.slice(0,4))}`;
  }else if(route==='albums'){
    const filter=new URLSearchParams(location.hash.split('?')[1]||'').get('available')==='1';
    main.innerHTML=`<span class="eyebrow">THE COLLECTION</span><h1 class="page-title">Every record has a world.</h1><p class="intro">${catalog.albums.length} releases in the catalog. ${catalog.tracks.length} full songs available now. Catalog-only releases will open as recordings arrive.</p>
      <div class="quick-buttons"><button class="primary" data-shuffle-all>⤨ Shuffle all songs</button><button class="secondary" data-start="all">▶ Play everything</button></div>
      <div class="pills"><a class="pill ${!filter?'active':''}" href="#albums">All releases</a><a class="pill ${filter?'active':''}" href="#albums?available=1">Available to play</a></div>${cards(catalog.albums.filter(a=>!filter||a.tracks.length),true)}`;
  }else if(route==='artists'){
    main.innerHTML=`<span class="eyebrow">THE PEOPLE BEHIND THE SOUND</span><h1 class="page-title">Independent by nature.</h1><p class="intro">Artists and collaborators from the Heavy Moose / Good Flippin Vibes catalog.</p><div class="artist-strip">${catalog.artists.map(artistCard).join('')}</div>`;
  }else if(route==='album'&&albums.has(id)){
    const a=albums.get(id);
    main.innerHTML=`<a class="eyebrow" href="#albums">← ALL RELEASES</a><div class="detail"><img src="${esc(a.cover)}" alt="${esc(a.title)} cover"><div><span class="eyebrow">${esc(a.genre)} / ${esc(a.year)}</span>${exclusiveBadge(a)}<h1>${esc(a.title)}</h1><p><a href="#artist/${esc(a.artistId)}">${esc(artists.get(a.artistId)?.name||'Artist')}</a> · ${a.tracks.length} of ${a.expectedTracks} songs available</p><div class="quick-buttons"><button class="primary" data-start="${esc(a.id)}" ${!a.tracks.length?'disabled':''}>▶ Play release</button><button class="secondary" data-shuffle-album="${esc(a.id)}" ${!a.tracks.length?'disabled':''}>⤨ Shuffle release</button></div></div></div>
    ${!a.tracks.length?'<p class="empty">This release is catalog-only. Recordings have not yet been supplied.</p>':`${a.tracks.length<a.expectedTracks?'<p class="intro">A selection from this release is available. Remaining songs have not been added yet.</p>':''}${songTable(a.tracks)}`}`;
  }else if(route==='artist'&&artists.has(id)){
    const a=artists.get(id),ids=allIds().filter(t=>tracks.get(t)?.artistId===id);
    main.innerHTML=`<a class="eyebrow" href="#artists">← ALL ARTISTS</a><div class="detail"><img src="${esc(a.image)}" alt="${esc(a.name)}"><div><span class="eyebrow">ARTIST / COLLABORATOR</span><h1>${esc(a.name)}</h1><p>${esc(a.description)}</p><div class="quick-buttons"><button class="primary" data-artist="${esc(id)}" ${!ids.length?'disabled':''}>▶ Play artist</button><button class="secondary" data-shuffle-artist="${esc(id)}" ${!ids.length?'disabled':''}>⤨ Shuffle artist</button></div></div></div>${heading('Discography')}${cards(catalog.albums.filter(a=>a.artistId===id),true)}`;
  }else if(route==='likes'){
    main.innerHTML=`<span class="eyebrow">YOUR OWN LITTLE COLLECTION</span><h1 class="page-title">The ones you come back to.</h1><p class="intro">${state.likes.length} liked songs, saved on this device. Tap the ♥ on any song to add or remove it.</p><div class="quick-buttons"><button class="primary" data-start="likes" ${!state.likes.length?'disabled':''}>▶ Play liked songs</button><button class="secondary" data-shuffle-collection="likes" ${!state.likes.length?'disabled':''}>⤨ Shuffle likes</button></div>${songTable(state.likes)}`;
  }else if(route==='recent'){
    main.innerHTML=`<span class="eyebrow">JUST PLAYED</span><h1 class="page-title">Your listening history.</h1><p class="intro">Your last ${state.recent.length} unique songs on this device. Nothing is sent to an account.</p><div class="quick-buttons"><button class="primary" data-start="recent" ${!state.recent.length?'disabled':''}>▶ Play recent</button><button class="secondary" data-clear="recent" ${!state.recent.length?'disabled':''}>Clear history</button></div>${songTable(state.recent)}`;
  }else if(route==='playlists'){
    const list=state.playlists.map(p=>`<article class="playlist-card"><div><h3><a href="#playlist/${esc(p.id)}">${esc(p.name)}</a></h3><p>${p.ids.length} songs · saved on this device</p></div><div class="quick-buttons"><a class="secondary" href="#playlist/${esc(p.id)}">Open ↗</a><button class="secondary" data-playlist-start="${esc(p.id)}" ${!p.ids.length?'disabled':''}>▶ Play</button></div></article>`).join('');
    main.innerHTML=`<span class="eyebrow">YOUR COLLECTIONS</span><h1 class="page-title">Your playlists.</h1><p class="intro">Organize favorite sounds without creating an account. Playlists stay in this browser, not in a cloud account.</p><form id="playlist-form" class="playlist-form"><label for="playlist-name">New playlist</label><input id="playlist-name" name="playlistName" maxlength="50" placeholder="Name your mix" required><button class="primary" type="submit">Create playlist</button></form><div class="quick-buttons"><button class="secondary" data-save-queue ${!state.queue.length?'disabled':''}>Save current queue as a playlist</button></div><div class="playlist-grid">${list||'<p class="empty">No playlists yet. Create one above or save your current queue.</p>'}</div>`;
  }else if(route==='playlist' && state.playlists.some(p=>p.id===id)){
    const p=state.playlists.find(p=>p.id===id);
    main.innerHTML=`<a class="eyebrow" href="#playlists">← MY PLAYLISTS</a><h1 class="page-title">${esc(p.name)}</h1><p class="intro">${p.ids.length} songs, saved only in this browser.</p><div class="quick-buttons"><button class="primary" data-playlist-start="${esc(p.id)}" ${!p.ids.length?'disabled':''}>▶ Play playlist</button><button class="secondary" data-shuffle-playlist="${esc(p.id)}" ${!p.ids.length?'disabled':''}>⤨ Shuffle playlist</button><button class="secondary" data-delete-playlist="${esc(p.id)}">Delete playlist</button></div>${songTable(p.ids)}`;
  }else if(route==='queue'){
    main.innerHTML=`<span class="eyebrow">COMING THROUGH THE SPEAKERS</span><h1 class="page-title">Your queue.</h1><p class="intro">${state.queue.length} tracks. Use ↑ and ↓ to reorder. Shuffle ${state.shuffle?'on':'off'} · Repeat ${state.repeat}.</p><div class="quick-buttons"><button class="primary" data-start="queue" ${!state.queue.length?'disabled':''}>▶ Play queue</button><button class="secondary" data-shuffle-all>⤨ Shuffle everything</button><button class="secondary" data-clear="queue" ${!state.queue.length?'disabled':''}>Clear queue</button></div><label class="setting-row"><input id="continuous" type="checkbox" ${state.continuous?'checked':''}><span><strong>Keep the music going</strong><small>After this queue ends, continue through the rest of the available library. Repeat All keeps the current queue looping instead.</small></span></label>${songTable(state.queue,{queue:true})}`;
  }else if(route==='library'){
    main.innerHTML='<span class="eyebrow">YOURS. NO ACCOUNT NECESSARY.</span><h1 class="page-title">Your collection, your rules.</h1>'
      +'<p class="intro">Your likes, playlists and queue are saved privately on this device. Export a small backup file to bring them to another phone or protect them if your browser storage is cleared.</p>'
      +'<div class="collection-stats"><div><strong>'+state.likes.length+'</strong><span>Liked songs</span></div><div><strong>'+state.playlists.length+'</strong><span>Playlists</span></div><div><strong>'+state.queue.length+'</strong><span>Queued tracks</span></div></div>'
      +'<section class="collection-panel"><div><span class="eyebrow">KEEP YOUR MUSIC COLLECTION</span><h2>Back it up. Bring it along.</h2><p>Download your saved selections as a JSON file, then import it here on another device. Import merges favorites and playlists without deleting what is already saved.</p><div class="quick-buttons"><button class="primary" data-export-library>↓ Export collection</button><button class="secondary" data-import-library>↑ Import backup</button></div><p class="collection-small">The backup contains song IDs, playlist names, queue and preferences—not MP3s, passwords, or browser data. Music still streams over the internet.</p></div></section>'
      +'<section class="collection-panel"><span class="eyebrow">LISTEN ANYWHERE</span><h2>One tap from your home screen.</h2><p>Add the Listening Room to your phone for an app-like launch. No app store, no subscription, and no sign-in.</p><div class="quick-buttons"><button class="secondary" data-open-install>Get the app ↗</button></div><p class="collection-small">Installed web apps and normal browser tabs may use different storage depending on the browser; export your collection before switching browsers or phones. Android Auto catalog browsing still needs a native app.</p></section>';
    main.insertAdjacentHTML('beforeend',diagnosticsPanel()+(roomTools?.panel()||''));
  }else if(route==='about'){
    main.innerHTML=`<article class="about"><span class="eyebrow">WELCOME IN</span><h1 class="page-title">A room for the music.</h1><p>The Heavy Moose / Good Flippin Vibes listening room brings independent artists together. Free listening. No subscriptions. Official YouTube videos may include YouTube advertising.</p><h2>Take your music further</h2><p>Play or shuffle the entire available catalog, make playlists, like songs, reorder your queue and continue into the next release automatically. These settings, your recent tracks and playback position are saved in this browser. Clearing browser data removes them; they do not sync between devices.</p><h2>On your phone or in the car</h2><p>Install from your browser’s Add to Home Screen option. Bluetooth and lock-screen playback controls use the browser’s Media Session support, which varies with device and Android version. A web app cannot provide native Android Auto album browsing or guarantee uninterrupted background playback, so test your phone and vehicle. Reopen the app and press Play if playback is interrupted.</p><h2>Listening-only recordings</h2><p>The app shell can load without a connection after your first visit, but streaming requires internet. Restricted recordings are not cached or available for offline downloads. A permitted download button appears only if an artist explicitly enables it.</p><p><a href="https://heavymoose.com" target="_blank" rel="noopener">Heavy Moose ↗</a> · <a href="https://goodflippinvibes.com" target="_blank" rel="noopener">Good Flippin Vibes ↗</a></p></article>`;
  }else{
    main.innerHTML='<h1 class="page-title">That frequency is quiet.</h1><p class="intro"><a href="#discover">Return to the listening room ↗</a></p>';
  }
  syncPlayer();
}
function newPlaylist(name,ids=[]){
  if(state.playlists.length>=30){toast('This device has reached the 30-playlist limit.');return null;}
  const clean=String(name||'').trim().slice(0,50);
  if(!clean){toast('Give your playlist a name first.');return null;}
  const id='mix-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7);
  const playlist={id,name:clean,ids:[...new Set(ids.filter(id=>tracks.has(id)))]};
  state.playlists.push(playlist);persist();return playlist;
}
function openPlaylistSave(id){
  if(!state.playlists.length){location.hash='#playlists';toast('Create a playlist, then save songs into it.');return;}
  const select=$('#playlist-select');
  select.innerHTML=state.playlists.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');
  $('#save-to-playlist').dataset.track=id;
  $('#save-dialog').showModal();
}
function setMediaPosition(){
  if(!cinema && 'mediaSession' in navigator && typeof navigator.mediaSession.setPositionState==='function' && Number.isFinite(audio.duration) && audio.duration>0){
    try{navigator.mediaSession.setPositionState({duration:audio.duration,playbackRate:audio.playbackRate,position:Math.min(audio.duration,Math.max(0,audio.currentTime))});}catch{}
  }
}
function diagnosticsPanel(){
  const on=diagnostics.enabled;
  return '<section class="collection-panel diagnostics-panel" aria-labelledby="diag-title"><div><span class="eyebrow">TROUBLESHOOTING</span><h2 id="diag-title">Playback diagnostics</h2>'
    +'<p class="collection-small">Player version: '+APP_VERSION+'</p>'
    +'<p>Off unless you turn it on. While on, this device keeps a short local log of playback events (play, pause, buffering, network and screen changes) so a problem can be described precisely. Nothing is sent anywhere; export the file only if you choose to share it.</p>'
    +'<label class="setting-row"><input type="checkbox" data-diag-toggle '+(on?'checked':'')+'><span><strong>Record playback diagnostics</strong><small>'+diagnostics.size+' events saved on this device (keeps the most recent 400).</small></span></label>'
    +'<div class="quick-buttons"><button class="secondary" data-diag-export '+(diagnostics.size?'':'disabled')+'>↓ Export diagnostics</button><button class="secondary" data-diag-clear '+(diagnostics.size?'':'disabled')+'>Clear diagnostics</button></div>'
    +'<p class="collection-small">Includes app version, song IDs and player timings; no names, accounts, locations or web addresses. The browser does not say whether a command came from a car, headphones or the lock screen, so the log does not guess.</p></div></section>';
}
function downloadJson(text,name){
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportCollection(){
  const data=createLibraryBackup(state,catalog.tracks);
  const blob=new Blob([data],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;
  link.download='HeavyMoose-Listening-Collection-'+new Date().toISOString().slice(0,10)+'.json';
  document.body.appendChild(link);
  link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
  toast('Collection backup saved. No music files were included.');
}
function isStandalone(){
  return !!(window.matchMedia?.('(display-mode: standalone)').matches||navigator.standalone===true);
}
function installInstructions(){
  const ua=navigator.userAgent||'';
  if(/iphone|ipad|ipod/i.test(ua))
    return 'On iPhone or iPad: open this page in Safari, tap Share, choose Add to Home Screen, then Add. Select Open as Web App when offered.';
  if(/android/i.test(ua))
    return 'On Android: open this page in Chrome or Samsung Internet, tap the browser menu (⋮), choose Install app or Add to Home screen, and confirm.';
  return 'In Chrome or Edge, open the browser menu and choose Install Listening Room (or Install app). On other browsers, add this page to your bookmarks or home screen.';
}
function openInstallHelp(){
  if(isStandalone()){toast('You are already using the installed Listening Room.');return;}
  if(installPrompt){invokeNativeInstall();return;}
  $('#install-steps').textContent=installInstructions();
  $('#install-native').hidden=!installPrompt;
  $('#install-help').showModal();
}
async function invokeNativeInstall(){
  const prompt=installPrompt;installPrompt=null;
  if(!prompt){openInstallHelp();return;}
  try{
    await prompt.prompt();
    await prompt.userChoice;
  }catch{
    $('#install-steps').textContent=installInstructions();
    $('#install-native').hidden=true;
    $('#install-help').showModal();
  }
}
async function boot(){
  const response=await fetch('./catalog.json',{cache:'no-cache'});
  if(!response.ok)throw Error('Catalog unavailable');
  catalog=await response.json();
  artists=new Map(catalog.artists.map(a=>[a.id,a]));
  albums=new Map(catalog.albums.map(a=>[a.id,a]));
  tracks=new Map(catalog.tracks.map(t=>[t.id,t]));
  state=restore(readStorage(),catalog.tracks);
  {const r=reconcileRelease(state,catalog);state=r.state;if(r.changed)persist();}
  lastCatalogCheck=Date.now();
  audio.volume=state.volume;$('#volume').value=state.volume;
  if(state.current){
    const restoredId=state.current,restoredTime=state.time;
    audio.src=tracks.get(restoredId).src;
    audio.addEventListener('loadedmetadata',()=>{
      if(state.current===restoredId && restoredTime>0 && restoredTime<audio.duration)audio.currentTime=restoredTime;
    },{once:true});
  }
  $('#year').textContent=new Date().getFullYear();
  $('.skip').onclick=e=>{e.preventDefault();main.focus();};
  main.addEventListener('input',e=>{
    const input=e.target.closest('[data-watch-search]');if(!input)return;
    const kind=input.dataset.collection,query=input.value.slice(0,120),results=main.querySelector('[data-watch-results]');
    if(!results)return;results.innerHTML=renderWatchResults(kind,query);
    main.querySelectorAll('[data-watch-collection]').forEach(link=>{link.href=watchHref(link.dataset.watchCollection,query);});
    window.history.replaceState(window.history.state,'',watchHref(kind,query));
  });
  main.addEventListener('change',e=>{const picker=e.target.closest('[data-viz-world]');if(picker)visualizer.setWorld(picker.value);});
  main.addEventListener('auxclick',e=>{if(e.button===1&&e.target.closest('[data-watch-external]')){releaseVideo();userPause('youtube-external');}});
  main.addEventListener('click',e=>{
    if(e.target.closest('[data-watch-external]')){releaseVideo();userPause('youtube-external');return;}
    const b=e.target.closest('button');if(!b||b.disabled)return;
    if(b.dataset.watchLoad){openVideo(b.dataset.watchLoad,b);return;}
    if(b.hasAttribute('data-watch-close')){const target=cinema?.button;releaseVideo();target?.focus();return;}
    if(b.dataset.vizTransport){const cmd=b.dataset.vizTransport;if(cmd==='play'){if(intent==='playing')userPause('visualize');else userPlay('visualize');}else if(cmd==='previous'||cmd==='next')userSkip(cmd==='next'?1:-1,'visualize');return;}
    if(b.dataset.vizMode){visualizer.setMode(b.dataset.vizMode);return;}
    if(b.hasAttribute('data-viz-motion')){visualizer.toggleMotion();return;}
    if(b.hasAttribute('data-viz-fullscreen')){visualizer.fullscreen().then(ok=>{if(!ok)toast('Full screen is not supported here.');});return;}
    if(b.dataset.play){
      const ids=[...main.querySelectorAll('tr[data-track]')].map(r=>r.dataset.track);
      playTrack(b.dataset.play,ids);return;
    }
    if(b.dataset.like){toggleLike(b.dataset.like);return;}
    if(b.dataset.next){
      const id=b.dataset.next;
      state.queue=enqueueNext(state.queue,state.current,id);
      state.upNext=[id,...state.upNext.filter(x=>x!==id && state.queue.includes(x))];
      persist();if(location.hash==='#queue')render();toast('Added to Play Next.');return;
    }
    if(b.dataset.add){
      if(!state.queue.includes(b.dataset.add))state.queue.push(b.dataset.add);
      persist();toast('Added to the end of your queue.');return;
    }
    if(b.dataset.save){openPlaylistSave(b.dataset.save);return;}
    if(b.hasAttribute('data-export-library')){exportCollection();return;}
    if(b.hasAttribute('data-diag-export')){diagnostics.flush();downloadJson(JSON.stringify(diagnostics.exportData({app:APP_VERSION,release:state.release||null,tracks:catalog?.tracks?.length||0}),null,2),'HeavyMoose-Listening-Diagnostics-'+new Date().toISOString().slice(0,10)+'.json');return;}
    if(b.hasAttribute('data-diag-clear')){diagnostics.clear();toast('Diagnostics cleared.');render();return;}
    if(b.hasAttribute('data-import-library')){$('#backup-file').click();return;}
    if(b.hasAttribute('data-open-install')){openInstallHelp();return;}
    if(b.dataset.remove!==undefined){
      const removed=state.queue.splice(Number(b.dataset.remove),1)[0];
      state.upNext=state.upNext.filter(x=>x!==removed);
      state.shuffleSeen=state.shuffleSeen.filter(x=>x!==removed);
      persist();render();return;
    }
    if(b.dataset.up!==undefined||b.dataset.down!==undefined){
      const up=b.dataset.up!==undefined;
      state.queue=moveInQueue(state.queue,Number(up?b.dataset.up:b.dataset.down),up?-1:1);
      persist();render();return;
    }
    if(b.dataset.clear){
      if(b.dataset.clear==='queue'){state.queue=[];state.upNext=[];state.shuffleSeen=[];}
      if(b.dataset.clear==='recent')state.recent=[];
      persist();render();return;
    }
    if(b.hasAttribute('data-shuffle-all')){shuffleAll();return;}
    if(b.hasAttribute('data-resume')){
      if(state.current)playTrack(state.current);
      else startList(state.queue.length?state.queue:allIds(),{source:state.queue.length?(state.queueSource||'list'):'all'});return;
    }
    if(b.dataset.shuffleAlbum){startList(albums.get(b.dataset.shuffleAlbum)?.tracks||[],{shuffle:true});return;}
    if(b.dataset.artist){startList(allIds().filter(id=>tracks.get(id)?.artistId===b.dataset.artist));return;}
    if(b.dataset.shuffleArtist){startList(allIds().filter(id=>tracks.get(id)?.artistId===b.dataset.shuffleArtist),{shuffle:true});return;}
    if(b.dataset.shuffleCollection){
      startList(b.dataset.shuffleCollection==='likes'?state.likes:state.recent,{shuffle:true});return;
    }
    if(b.dataset.playlistStart||b.dataset.shufflePlaylist){
      const p=state.playlists.find(p=>p.id===(b.dataset.playlistStart||b.dataset.shufflePlaylist));
      if(p)startList(p.ids,{shuffle:!!b.dataset.shufflePlaylist});return;
    }
    if(b.dataset.deletePlaylist){
      const p=state.playlists.find(p=>p.id===b.dataset.deletePlaylist);
      if(p&&confirm('Delete playlist "'+p.name+'"? This cannot be undone.')){
        state.playlists=state.playlists.filter(x=>x.id!==p.id);persist();location.hash='#playlists';render();
      }return;
    }
    if(b.hasAttribute('data-save-queue')){
      const p=newPlaylist('Queue mix '+(state.playlists.length+1),state.queue);
      if(p){location.hash='#playlist/'+p.id;render();toast('Queue saved as a playlist.');}return;
    }
    if(b.dataset.video && watch.byId.has(b.dataset.video)){location.hash='#watch/'+b.dataset.video;return;}
    if(b.dataset.start){
      const key=b.dataset.start;
      if(key==='all')state.repeat='all';
      const list=key==='all'?allIds():key==='likes'?state.likes:key==='recent'?state.recent:key==='queue'?state.queue:albums.get(key)?.tracks||[];
      startList(list,{source:key==='all'?'all':'list'});
    }
  });
  main.addEventListener('submit',e=>{
    if(e.target.id!=='playlist-form')return;
    e.preventDefault();
    const name=e.target.elements.playlistName.value;
    const p=newPlaylist(name);
    if(p){render();toast('Playlist created. Use ▦ on any song to add music.');}
  });
  main.addEventListener('change',e=>{
    if(e.target.matches('[data-diag-toggle]')){diagnostics.setEnabled(e.target.checked);if(e.target.checked)diag('diagnostics-on',{app:APP_VERSION,release:state.release,online:navigator.onLine});render();return;}
    if(e.target.id==='continuous'){
      state.continuous=e.target.checked;persist();
      toast(state.continuous?'Continuous listening on.':'Continuous listening off.');
    }
  });
  // The button acts on the listener's intent, which is also what it displays.
  const togglePlayback=()=>{if(intent==='playing')userPause('button');else userPlay('button');};
  const toggleShuffle=()=>{
    state.shuffle=!state.shuffle;state.shuffleSeen=state.shuffle && state.current?[state.current]:[];
    persist();syncPlayer();if(location.hash==='#queue')render();toast('Shuffle '+(state.shuffle?'on':'off'));
  };
  const cycleRepeat=()=>{
    state.repeat={off:'all',all:'one',one:'off'}[state.repeat];
    persist();syncPlayer();if(location.hash==='#queue')render();toast('Repeat '+state.repeat);
  };
  for(const id of ['#play','#full-play'])$(id).onclick=togglePlayback;
  for(const id of ['#next','#full-next'])$(id).onclick=()=>userSkip(1,'button');
  for(const id of ['#previous','#full-previous'])$(id).onclick=()=>userSkip(-1,'button');
  for(const id of ['#now-like','#full-like'])$(id).onclick=()=>state.current&&toggleLike(state.current);
  for(const id of ['#shuffle','#full-shuffle'])$(id).onclick=toggleShuffle;
  for(const id of ['#repeat','#full-repeat'])$(id).onclick=cycleRepeat;
  $('#expand-player').onclick=()=>$('#full-player').showModal();
  $('#close-player').onclick=()=>$('#full-player').close();
  for(const id of ['#full-queue','#full-likes','#full-library','#full-visualize','#full-watch'])$(id).onclick=()=>$('#full-player').close();
  $('#save-to-playlist').onclick=()=>{
    const p=state.playlists.find(p=>p.id===$('#playlist-select').value);
    const id=$('#save-to-playlist').dataset.track;
    if(p&&tracks.has(id)){
      if(!p.ids.includes(id))p.ids.push(id);
      persist();$('#save-dialog').close();if(location.hash.startsWith('#playlist/'))render();
      toast('Saved to '+p.name+'.');
    }
  };
  $('#volume').oninput=e=>{audio.volume=Number(e.target.value);state.volume=audio.volume;persist();};
  for(const id of ['#seek','#full-seek']){
    $(id).oninput=e=>{
      if(Number.isFinite(audio.duration)&&audio.duration>0)userSeek(audio.duration*Number(e.target.value)/100,'slider');
    };
  }
  let lastSave=0,lastPosition=0;
  const updateTimeline=()=>{
    const d=audio.duration,p=d>0&&Number.isFinite(d)?audio.currentTime/d*100:0;
    for(const id of ['#elapsed','#full-elapsed'])$(id).textContent=time(audio.currentTime);
    for(const id of ['#duration','#full-duration'])$(id).textContent=time(d);
    for(const id of ['#seek','#full-seek'])$(id).value=p;
    if(!audio.error&&!audio.seeking&&audio.currentTime>0&&!recovery){state.time=audio.currentTime;lastGoodTime=audio.currentTime;}
    const now=Date.now();
    if(now-lastPosition>1000){setMediaPosition();lastPosition=now;}
    if(d>0&&Number.isFinite(d)&&d-audio.currentTime<25&&!audio.paused&&(!plannedNext||plannedNext.key!==planKey()))planNext();
    if(now-lastSave>3000){persist();lastSave=now;}
  };
  audio.ontimeupdate=updateTimeline;audio.onloadedmetadata=updateTimeline;
  // Advance from the media element's own 'ended' event (fires with the screen off), synchronously.
  audio.onended=()=>{
    // Events may be delivered after a newer command/source change. A late ending must never
    // restart an explicitly paused/stopped session or skip the newly playing recording.
    if(intent!=='playing'||!audio.ended||recovery){diag('ended-ignored');return;}
    diag('auto-advance');skip(1,true);
  };
  audio.onplay=()=>{if(cinema){if(!audio.paused)pauseElement();return;}internalPause=0;syncPlayer();if('mediaSession'in navigator)navigator.mediaSession.playbackState='playing';};
  audio.onplaying=()=>{if(recovery&&recovery.id===state.current){diag('retry-recovered',{attempt:recovery.attempt,at:audio.currentTime});clearTimeout(recovery.timer);recovery=null;}syncPlayer();};
  audio.onpause=()=>{
    // Read the element's current state, not just the queued event's name. A source change can
    // queue a pause that arrives after play() has already resumed the same element.
    if(!audio.paused){internalPause=0;diag('stale-pause-ignored');return;}
    if(internalPause){internalPause=0;visualizer.update();return;}             // our own pause or source change
    // The 'pause' that precedes 'ended' is not a user pause: keep intent and the media session
    // 'playing' so Android keeps the session (and the page) alive across the track change.
    if(audio.ended)return;
    if(audio.error||recovery)return;                          // handled by recovery
    // Anything else is a pause the browser or system made without a command from this app
    // (for example another app took audio focus). Respect it: do not auto-resume.
    diag('external-pause',{});
    intent='paused';supersede('external-pause');persist();syncPlayer();
    if('mediaSession'in navigator)navigator.mediaSession.playbackState='paused';
  };
  audio.onerror=()=>{
    const code=audio.error?audio.error.code:0;
    diag('media-error',{code});
    // Bounded recovery of the same recording at the same position, only while the listener wants
    // playback. Nothing is skipped: after the last attempt the player waits for Play.
    if(intent==='playing'&&state.current&&tracks.has(state.current)&&code!==1){scheduleRecovery();return;}
    if('mediaSession'in navigator)navigator.mediaSession.playbackState='paused';
    toast('Recording unavailable. Check your connection, then press Play to retry.');syncPlayer();};
  window.addEventListener('online',()=>{diag('online',{});if(recovery&&intent==='playing'){clearTimeout(recovery.timer);attemptRecovery(recovery.token,'online');}});
  window.addEventListener('offline',()=>diag('offline',{}));
  for(const type of ['playing','waiting','stalled','ended','loadedmetadata','emptied','suspend'])audio.addEventListener(type,()=>{if(diagnostics.enabled)diag('media-'+type,{});});
  audioMediaHandlers(true);
  audio.addEventListener('seeked',()=>visualizer.update());
  $('#backup-file').onchange=async event=>{
    const file=event.target.files?.[0];
    event.target.value='';
    if(!file)return;
    if(file.size>1024*1024){toast('Backup is too large. The Listening Room supports files up to 1 MB.');return;}
    try{
      const result=mergeLibraryBackup(await file.text(),state,catalog.tracks);
      const report=result.summary;
      const message='Import this collection? '+report.addedLikes+' new likes, '+report.addedPlaylists+' new playlists. Existing saved songs and playlists will be kept.';
      if(!confirm(message))return;
      const before=state.current;
      state=result.state;
      if(!before && state.current && tracks.has(state.current)){
        const resumeId=state.current,resumeTime=state.time;
        audio.src=tracks.get(resumeId).src;sourceGeneration++;
        audio.addEventListener('loadedmetadata',()=>{
          if(state.current===resumeId && resumeTime>0 && resumeTime<audio.duration)audio.currentTime=resumeTime;
        },{once:true});
      }
      persist();render();
      toast('Collection restored. '+(report.skippedUnknownTrackReferences?'Unavailable songs skipped: '+report.skippedUnknownTrackReferences+'.':'Likes and playlists are saved on this device.'));
    }catch(err){toast(err.message||'Unable to open this collection backup.');}
  };
  $('#install').onclick=openInstallHelp;
  $('#close-install').onclick=()=>$('#install-help').close();
  $('#install-native').onclick=async()=>{
    $('#install-help').close();
    await invokeNativeInstall();
  };
  window.addEventListener('appinstalled',()=>{
    installPrompt=null;
    $('#install').hidden=true;
    toast('The Listening Room was added to your device.');
  });
  if(isStandalone())$('#install').hidden=true;
  $('#search').oninput=render;
  window.addEventListener('hashchange',()=>{
    $('#search').value='';if($('#full-player').open)$('#full-player').close();
    render();window.scrollTo(0,0);
  });
  window.addEventListener('pagehide',()=>{releaseVideo();visualizer.unmount();persist();});
  document.addEventListener('visibilitychange',()=>{diag('visibility',{state:document.visibilityState});if(document.visibilityState==='hidden'){releaseVideo();visualizer.update();persist();diagnostics.flush();}else{visualizer.update();refreshCatalog();}});
  window.addEventListener('pagehide',e=>{diag('pagehide',{persisted:e.persisted});diagnostics.flush();});
  for(const type of ['freeze','resume'])document.addEventListener(type,()=>{diag('lifecycle-'+type,{});if(type==='freeze')diagnostics.flush();});
  window.addEventListener('online',()=>refreshCatalog());
  window.addEventListener('pageshow',e=>{diag('pageshow',{persisted:e.persisted});if(e.persisted){render();refreshCatalog(true);}});
  if('serviceWorker'in navigator)navigator.serviceWorker.addEventListener('controllerchange',()=>diag('sw-controllerchange',{}));
  roomTools=setupRoom({audio,current:()=>state.current,library:()=>tracks,play:(id,ids)=>playTrack(id,ids,true,'all'),skip:d=>userSkip(d,'tv'),toggle:togglePlayback,release:releaseVideo});
  diag('boot',{app:APP_VERSION,release:state.release,tracks:catalog.tracks.length,online:navigator.onLine,visibility:document.visibilityState});
  render();
  if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'})
    .then(reg=>{swRegistration=reg;})
    .catch(()=>toast('Offline app shell unavailable in this browser. Streaming is ready.'));
}
let swRegistration=null;
// An installed app can stay open for days. When it comes back to the foreground, check for a new
// catalog release and adopt it in place (playback continues); whole-library queues gain the new songs.
async function refreshCatalog(force=false){
  if(!catalog||(!force&&Date.now()-lastCatalogCheck<60000))return;
  lastCatalogCheck=Date.now();
  try{swRegistration?.update?.().catch(()=>{});}catch{}
  try{
    const response=await fetch('./catalog.json',{cache:'no-cache'});if(!response.ok)return;
    const fresh=await response.json();
    const release=catalogRelease(fresh.tracks);if(release===state.release)return;
    const added=fresh.tracks.length-catalog.tracks.length;
    catalog=fresh;
    artists=new Map(catalog.artists.map(a=>[a.id,a]));albums=new Map(catalog.albums.map(a=>[a.id,a]));tracks=new Map(catalog.tracks.map(t=>[t.id,t]));
    const keepTime=audio.currentTime;
    state=restore(JSON.stringify(state),catalog.tracks);
    state=reconcileRelease(state,catalog,release).state;state.time=keepTime||state.time;plannedNext=null;
    persist();
    if(!document.querySelector('dialog[open]'))render();syncPlayer();
    toast(added>0?'New music is here: '+added+' more songs. Shuffle All now includes them.':'The music library was updated.');
  }catch{}
}
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('#install').hidden=isStandalone();});
boot().catch(()=>{main.innerHTML='<h1 class="page-title">The room is taking a moment.</h1><p class="empty">We could not load the catalog. Check your connection and reload this page.</p>';});
