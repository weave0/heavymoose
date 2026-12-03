// Watch exploration: no iframe, new playback session, storage key or audio engine.
export const CHANNEL='UCrGqGbSQYxxNAjsvlQ8tT8g';
const ID=/^[A-Za-z0-9_-]{11}$/;
const THUMB=/^https:\/\/i\.ytimg\.com\/vi\/([A-Za-z0-9_-]{11})\/(?:maxresdefault|hqdefault|sddefault|mqdefault|default)\.jpg$/;
const TTL=30*24*60*60*1000;
const PAGE_SIZE=12;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const channelUrl='https://www.youtube.com/channel/'+CHANNEL;
export const youtubeUrl=id=>ID.test(id)?'https://www.youtube.com/watch?v='+id:null;
export function isFresh(snapshot,now=Date.now()){
  const checked=Date.parse(snapshot?.verifiedAt);
  return Number.isFinite(checked)&&checked<=now&&now-checked<TTL;
}
export function validateWatch(snapshot,catalog){
  if(snapshot?.schema!==1||snapshot.channelId!==CHANNEL||!Array.isArray(snapshot.videos))throw Error('Invalid video catalog');
  const ids=new Set(),tracks=new Map(catalog.tracks.map(t=>[t.id,t])),albums=new Set(catalog.albums.map(a=>a.id));
  for(const v of snapshot.videos){
    if(!ID.test(v.id)||ids.has(v.id)||typeof v.title!=='string'||!v.title.trim()||!Number.isFinite(Date.parse(v.publishedAt))||!Number.isInteger(v.duration)||v.duration<0||!['music-videos','channel-uploads'].includes(v.collection)||v.embedStatus!=='unverified'||v.thumbnail?.match(THUMB)?.[1]!==v.id)throw Error('Invalid video metadata: '+v.id);
    if(v.trackId&&(!tracks.has(v.trackId)||tracks.get(v.trackId).albumId!==v.albumId))throw Error('Invalid track link: '+v.id);
    if(v.albumId&&!albums.has(v.albumId))throw Error('Invalid album link: '+v.id);
    ids.add(v.id);
  }
  if(!ids.has(snapshot.featuredId))throw Error('Invalid featured production');
  return snapshot;
}
export function filterVideos(videos,collection='all',query=''){
  const q=query.trim().toLowerCase();
  return videos.filter(v=>(collection==='all'||v.collection===collection)&&(!q||v.title.toLowerCase().includes(q))).slice().sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)||a.id.localeCompare(b.id));
}
export function pageVideos(videos,page=1){
  const count=Math.max(1,Math.ceil(videos.length/PAGE_SIZE));
  const current=Math.min(count,Math.max(1,Number.isInteger(page)?page:1));
  return {current,count,items:videos.slice((current-1)*PAGE_SIZE,current*PAGE_SIZE)};
}
export const runtime=s=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
// Explicitly confirmed by the existing Restricted feature, not fuzzy title matching.
export const trackWatchId=id=>id==='heavy-moose-80s-maybe-included-3'?'mde4tAc-s9o':null;
let pending,loaded,generation=0;
export function invalidateWatch(){generation++;}
function getSnapshot(){
  if(loaded)return Promise.resolve(loaded);
  if(!pending)pending=fetch('./watch-catalog.json',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Catalog unavailable');return r.json();}).then(data=>{loaded=data;return data;}).finally(()=>{pending=null;});
  return pending;
}
function external(url,label,cls='watch-action'){return '<a class="'+cls+'" data-watch-external href="'+esc(url)+'" target="_blank" rel="noopener">'+esc(label)+' ↗</a>';}
function picture(v,hero=false){return '<img src="'+esc(v.thumbnail)+'" alt="'+esc(v.title)+' — YouTube thumbnail" width="480" height="360" '+(hero?'fetchpriority="high"':'loading="lazy"')+' decoding="async">';}
function tile(v){return '<article class="watch-tile"><a class="watch-thumb" href="#watch/'+v.id+'">'+picture(v)+'<span class="watch-runtime">'+runtime(v.duration)+'</span></a><h3><a href="#watch/'+v.id+'">'+esc(v.title)+'</a></h3><p>'+esc(v.publishedAt.slice(0,10))+' · YouTube</p></article>';}
function disclosure(){return '<p class="watch-disclosure">Official Heavy Moose uploads, sourced from YouTube. Thumbnails are loaded from YouTube; selecting Watch on YouTube pauses room audio and opens YouTube. <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube Terms</a> · <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google Privacy Policy</a>. New embedded playback is not enabled in this prototype.</p>';}
function layout(snapshot,id,query,catalog,page){
  const all=filterVideos(snapshot.videos);
  const selected=all.find(v=>v.id===id);
  if(selected){
    const album=catalog.albums.find(a=>a.id===selected.albumId);
    const related=all.filter(v=>v.id!==selected.id&&v.collection===selected.collection).slice(0,4);
    return '<section class="watch-room"><a class="watch-back" href="#watch">← Watch library</a><p class="watch-kicker">HEAVY MOOSE / CINEMA</p><h1>'+esc(selected.title)+'</h1><p class="watch-meta">'+runtime(selected.duration)+' · '+esc(selected.publishedAt.slice(0,10))+' · Official YouTube upload</p><div class="watch-stage">'+picture(selected,true)+'</div><div class="watch-controls">'+external(youtubeUrl(selected.id),'Watch on YouTube')+(album?'<a class="watch-secondary" href="#album/'+esc(album.id)+'">Explore '+esc(album.title)+'</a>':'')+'<a class="watch-secondary" href="#discover">Return to listening</a></div><p class="watch-meta">Your queue and listening position stay in the room. Press Play when you return.</p><h2>More to explore</h2><div class="watch-grid">'+related.map(tile).join('')+'</div>'+disclosure()+'</section>';
  }
  const collection=['all','music-videos','channel-uploads'].includes(id)?id:'all';
  const featured=all.find(v=>v.id===snapshot.featuredId);
  const filtered=filterVideos(all,collection,query);
  const p=pageVideos(filtered,page);
  const hero=!query&&collection==='all'&&p.current===1?'<section class="watch-hero"><div class="watch-hero-art">'+picture(featured,true)+'</div><div class="watch-hero-copy"><p class="watch-kicker">FEATURED PRODUCTION / HEAVY MOOSE</p><h2>'+esc(featured.title)+'</h2><p>'+runtime(featured.duration)+' · Official YouTube upload</p><a class="watch-action" href="#watch/'+featured.id+'">Explore production →</a></div></section>':'';
  const filters=[['all','All uploads'],['music-videos','Music videos'],['channel-uploads','Other channel uploads']].map(([key,label])=>'<a class="watch-filter" '+(key===collection?'aria-current="page" ':'')+'href="#watch/'+key+'">'+label+'</a>').join('');
  const pageLink=(n,label)=>'<a class="watch-secondary" href="#watch/'+collection+'?page='+n+'">'+label+'</a>';
  return '<section class="watch-room"><p class="watch-kicker">HEAVY MOOSE / THE VISUAL LIBRARY</p><h1>Watch.</h1><p class="watch-intro">A world beyond the recording. Explore the official visual catalog, then return to the music.</p>'+hero+'<nav class="watch-filters" aria-label="Video collections">'+filters+'</nav><div class="watch-heading"><h2>'+(query?'Search results':'The latest visions')+'</h2><span>'+filtered.length+' productions</span></div><div class="watch-grid">'+p.items.map(tile).join('')+'</div>'+(filtered.length?'':'<p class="empty">No videos match this search.</p>')+(!query&&p.count>1?'<div class="watch-controls">'+(p.current>1?pageLink(p.current-1,'← Previous'):'')+'<span>Page '+p.current+' of '+p.count+'</span>'+(p.current<p.count?pageLink(p.current+1,'Next →'):'')+'</div>':'')+external(channelUrl,'Official YouTube channel','watch-secondary')+disclosure()+'</section>';
}
export async function renderWatch({main,id,query,catalog,page}){
  const current=++generation;
  main.innerHTML='<section class="watch-room"><p class="watch-kicker">HEAVY MOOSE / WATCH</p><h1>Watch.</h1><p role="status" class="watch-meta">Opening the visual library…</p></section>';
  try{
    const data=validateWatch(await getSnapshot(),catalog);
    if(current!==generation)return;
    if(!isFresh(data))throw Error('Video catalog needs a fresh verification');
    main.innerHTML=layout(data,id,query,catalog,page);
  }catch{
    if(current!==generation)return;
    main.innerHTML='<section class="watch-room"><h1>Watch.</h1><p class="empty">The video catalog is unavailable or needs a fresh verification. Your music library is unaffected.</p>'+external(channelUrl,'Open official YouTube channel')+' <a class="watch-secondary" href="#discover">Return to listening</a>'+disclosure()+'</section>';
  }
}
