/* Heavy Moose: a single searchable, paginated official YouTube catalog. */
function catalogModel(records) {
  const seen = new Set();
  const videos = (Array.isArray(records) ? records : []).filter(v => {
    if (!v || v.inChannelUploads !== true || !/^[A-Za-z0-9_-]{11}$/.test(v.videoId || '') || seen.has(v.videoId)) return false;
    seen.add(v.videoId);
    return true;
  });
  const number = v => v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
  const date = v => Date.parse(v.publishedAt || '') || 0;
  const newest = (a,b) => date(b)-date(a) || (number(a.channelUploadIndex) ?? Infinity)-(number(b.channelUploadIndex) ?? Infinity) || a.videoId.localeCompare(b.videoId);
  const text = v => [v.title,v.rawTitle,v.associatedReleaseTitle,v.associatedTrackTitle].filter(Boolean).join(' ').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  function select({query='',scope='all',sort='newest',year='all'}={}) {
    const words = query.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().split(/\s+/).filter(Boolean);
    return videos.filter(v => (scope !== 'official' || v.inOfficialMusicVideosPlaylist === true) &&
      (year === 'all' || String(v.publishedAt || '').slice(0,4) === year) &&
      words.every(w => text(v).includes(w))).sort((a,b) => {
        if(sort==='oldest') return date(a)-date(b) || newest(a,b);
        if(sort==='popular') return (number(b.youtubeViewCount) ?? -1)-(number(a.youtubeViewCount) ?? -1) || newest(a,b);
        if(sort==='title') return String(a.title || a.videoId).localeCompare(String(b.title || b.videoId)) || newest(a,b);
        return newest(a,b);
      });
  }
  return {videos,select,years:[...new Set(videos.map(v=>String(v.publishedAt||'').slice(0,4)).filter(v=>/^\d{4}$/.test(v)))].sort().reverse()};
}

if (typeof module !== 'undefined' && module.exports) module.exports = {catalogModel};
if (typeof document !== 'undefined') (function () {
  'use strict';
  const grid = document.querySelector('[data-hm-youtube-library-grid]') || document.getElementById('official-video-grid');
  if (!grid || !window.fetch) return;
  const group = grid.closest('.video-group');
  if (!group || group.dataset.catalogReady) return;
  group.dataset.catalogReady = 'loading';
  const PAGE = 24;
  const el = (tag,cls,txt) => {const n=document.createElement(tag);if(cls)n.className=cls;if(txt!=null)n.textContent=txt;return n;};
  const url = v => 'https://www.youtube.com/watch?v='+v.videoId;
  const stamp = v => {const d=new Date(v);return Number.isNaN(d.getTime())?'':d.toLocaleDateString('en-US',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'});};
  const duration = v => {if(v==null||v===''||!Number.isFinite(Number(v))||Number(v)<=0)return '';const s=Math.floor(Number(v));const h=Math.floor(s/3600);return (h?h+':':'')+String(Math.floor(s/60)%60).padStart(h?2:1,'0')+':'+String(s%60).padStart(2,'0');};
  const link = (href,txt) => {const a=el('a','',txt);a.href=href;return a;};
  let active=null;
  document.addEventListener('hm:video-play',e=>{if(!e.detail||e.detail.source!=='catalog')closePlayer();});
  function closePlayer(restoreFocus=false) {
    if(!active)return;
    const {frame,button,card,close}=active;active=null;close.hidden=true;
    if(frame.isConnected)frame.replaceWith(button);
    card.classList.remove('is-playing');
    if(restoreFocus&&button.isConnected)button.focus();
  }
  function card(v) {
    const c=el('article','video-card hm-catalog-card');
    c.dataset.videoId=v.videoId;
    const title=v.title||v.rawTitle||v.videoId;
    const button=el('button','video-facade');button.type='button';button.setAttribute('aria-label','Play '+title);
    const img=el('img');img.src='https://i.ytimg.com/vi/'+v.videoId+'/hqdefault.jpg';img.alt='';img.width=480;img.height=360;img.loading='lazy';img.decoding='async';
    button.append(img);
    const play=el('span','video-play');play.setAttribute('aria-hidden','true');button.append(play);
    const time=duration(v.youtubeDurationSeconds);if(time)button.append(el('span','hm-video-duration',time));
    const body=el('div','video-card-body');body.append(el('h3','hm-video-title',title));
    const meta=[stamp(v.publishedAt)];
    if(v.youtubeViewCount!=null&&v.youtubeViewCount!==''&&Number.isFinite(Number(v.youtubeViewCount)))meta.push(Number(v.youtubeViewCount).toLocaleString('en-US')+' views');
    body.append(el('p','video-meta',meta.filter(Boolean).join(' · ')));
    const watch=link(url(v),'YouTube ↗');watch.target='_blank';watch.rel='noopener noreferrer';watch.setAttribute('aria-label','Watch '+title+' on YouTube');body.append(watch);
    if(typeof v.watchPage==='string'&&/^\/?(?:watch\/|videos\/)[a-zA-Z0-9_./-]+\.html$/.test(v.watchPage)&&!v.watchPage.includes('..'))body.append(link(v.watchPage,'Watch page'));
    const close=el('button','hm-video-close','Close player');close.type='button';close.hidden=true;body.append(close);
    c.append(button,body);
    button.addEventListener('click',()=>{
      if(v.youtubePlayable===false||v.youtubeEmbeddable===false){window.open(url(v),'_blank','noopener,noreferrer');return;}
      closePlayer();
      document.dispatchEvent(new CustomEvent('hm:video-play',{detail:{source:'catalog'}}));
      const frame=el('iframe');frame.src='https://www.youtube-nocookie.com/embed/'+v.videoId+'?autoplay=1&rel=0';
      frame.title=title;frame.allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';frame.allowFullscreen=true;
      c.classList.add('is-playing');button.replaceWith(frame);active={frame,button,card:c,close};close.hidden=false;close.focus();
    });
    close.addEventListener('click',()=>{closePlayer(true);});
    return c;
  }
  function control(label,node) {const wrap=el('label','hm-video-field');wrap.append(el('span','',label),node);return wrap;}
  function select(options) {const n=el('select');for(const [value,title] of options){const o=el('option','',title);o.value=value;n.append(o);}return n;}
  fetch('assets/data/media-library.json',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Catalog unavailable');return r.json();}).then(media=>{
    const model=catalogModel(media.videos);
    if(!model.videos.length)throw Error('No verified public uploads');
    const heading=group.querySelector('h2'), label=group.querySelector('.section-label');
    const intro=document.querySelector('.page-intro');
    if(heading)heading.textContent='Explore the full YouTube catalog';
    if(label)label.textContent=model.videos.length+' verified channel uploads';
    if(intro){
      const p=intro.querySelector('p');if(p)p.textContent='Find a film, explore the newest releases, or revisit a favorite. Every public channel upload in our latest verified snapshot is searchable here.';
      const a=intro.querySelector('.btn-primary');if(a){a.href='https://www.youtube.com/@HeavyMoose/videos';a.textContent='Open YouTube channel';}
      const actions=intro.querySelector('.page-actions');if(actions){const playlist=link('https://www.youtube.com/playlist?list=PLqKeZP1HGoZmqeR60aYzywnEJDY227xgZ','Official music videos playlist');playlist.className='btn btn-outline';actions.append(playlist);}
    }
    const controls=el('div','hm-video-controls');
    const search=el('input');search.type='search';search.placeholder='Search video or album…';search.autocomplete='off';
    const sort=select([['newest','Newest first'],['popular','Most viewed'],['oldest','Oldest first'],['title','Title A–Z']]);
    const scope=select([['all','All channel uploads'],['official','Official playlist only']]);
    const year=select([['all','All years'],...model.years.map(v=>[v,v])]);
    const reset=el('button','hm-video-reset','Clear filters');reset.type='button';
    controls.append(control('Search',search),control('Sort',sort),control('Collection',scope));
    if(model.years.length>1)controls.append(control('Year',year));
    controls.append(reset);
    const status=el('p','hm-video-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    const updated=el('p','hm-video-source');
    const refreshed=media.youtubeMetricsUpdatedAt||media.videosUpdatedAt;
    const age=Date.now()-Date.parse(refreshed||'');
    updated.textContent=stamp(refreshed)?'YouTube catalog snapshot: '+stamp(refreshed)+(age>172800000?' · May be out of date; check YouTube for new uploads.':''):'Catalog update time unavailable.';
    updated.append(document.createTextNode(' '),link('https://www.youtube.com/@HeavyMoose/videos','See current channel uploads.'));
    const more=el('button','hm-video-more','Show more videos');more.type='button';
    const footer=el('div','hm-video-pagination');footer.append(more);
    grid.before(controls,status,updated);grid.after(footer);grid.classList.add('hm-video-catalog');
    let visible=PAGE, matches=[];
    function update(append=false){
      if(!append){closePlayer();matches=model.select({query:search.value,scope:scope.value,sort:sort.value,year:year.value});visible=PAGE;grid.replaceChildren();}
      const start=append?grid.childElementCount:0;
      const frag=document.createDocumentFragment();
      matches.slice(start,visible).forEach(v=>frag.append(card(v)));grid.append(frag);
      if(!matches.length)grid.append(el('p','hm-video-empty','No matching videos. Try another search or clear the filters.'));
      const shown=Math.min(visible,matches.length);
      status.textContent='Showing '+shown+' of '+matches.length+' matching videos · '+model.videos.length+' total uploads';
      more.hidden=shown>=matches.length;more.textContent='Show '+Math.min(PAGE,Math.max(0,matches.length-shown))+' more videos';
      if(append&&grid.children[start]){const first=grid.children[start].querySelector('button');if(first)first.focus({preventScroll:true});}
    }
    search.addEventListener('input',()=>update());[scope,sort,year].forEach(n=>n.addEventListener('change',()=>update()));
    reset.addEventListener('click',()=>{search.value='';scope.value='all';sort.value='newest';year.value='all';update();search.focus();});
    more.addEventListener('click',()=>{visible+=PAGE;update(true);});
    update();group.dataset.catalogReady='true';
  }).catch(err=>{group.dataset.catalogReady='fallback';console.warn('YouTube snapshot unavailable; retaining fallback',err);const note=el('p','hm-video-source','Showing saved video selections. ');note.append(link('https://www.youtube.com/@HeavyMoose/videos','Browse all current uploads on YouTube.'));grid.before(note);});
})();
