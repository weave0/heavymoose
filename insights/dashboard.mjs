import fs from 'node:fs';
import catalog from '../listen/catalog.json' with {type:'json'};
import {pathToFileURL} from 'node:url';

export function summarize(rows, days, today) {
  const albums = new Map(catalog.albums.map(a=>[a.id,a.title]));
  const tracks = new Map(catalog.tracks.map(t=>[t.id,t]));
  const blank = name => ({name,open:0,start:0,listen:0,error:0,background_error:0});
  const totals=blank('Total'), daily=new Map(), songs=new Map(), records=new Map();
  for(let i=days-1;i>=0;i--){
    const day=new Date(Date.parse(today)-86400000*i).toISOString().slice(0,10);
    daily.set(day,blank(day));
  }
  function add(map,id,name,kind,n){
    if(!map.has(id))map.set(id,blank(name));
    map.get(id)[kind]+=n;
  }
  for(const {day,kind,track,total} of rows){
    if(!daily.has(day))continue;
    if(!['open','start','listen','error','background_error'].includes(kind) ||
      !Number.isSafeInteger(total) || total<0 || typeof track!=='string' ||
      (kind==='open')!==(track===''))throw Error('Invalid daily count');
    totals[kind]+=total;
    daily.get(day)[kind]+=total;
    if(!track)continue;
    const song=tracks.get(track);
    const album=albums.get(song?.albumId)||'Archived';
    add(songs,track,song?song.title+' · '+album:track,kind,total);
    add(records,song?.albumId||'archived',album,kind,total);
  }
  const rank=map=>[...map.values()].sort((a,b)=>b.listen-a.listen||b.start-a.start);
  return {totals,daily:[...daily.values()].reverse(),songs:rank(songs),albums:rank(records)};
}

const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function table(label,items,dates=false){
  const max=Math.max(1,...items.map(i=>i.listen));
  return '<h2>'+label+'</h2>'+(items.length?'<div><table><thead><tr><th>'+(dates?'UTC day</th><th>Opens':'Name')+
    '</th><th>Starts</th><th>Listens</th><th>Visible errors</th><th>Hidden errors</th></tr></thead><tbody>'+
    items.map(i=>'<tr><td>'+escape(i.name)+'</td>'+(dates?'<td>'+i.open+'</td>':'')+
      '<td>'+i.start+'</td><td><span style="width:'+100*i.listen/max+'%"></span>'+i.listen+
      '</td><td>'+i.error+'</td><td>'+i.background_error+'</td></tr>').join('')+
    '</tbody></table></div>':'<p>No song events recorded in this period.</p>');
}

export function dashboard(rows,today=new Date().toISOString().slice(0,10)){
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Heavy Moose • Listening report</title>
<style>
body{background:#09060f;color:#f6efff;font:16px system-ui;margin:5vw auto;padding:0 5vw;max-width:1100px}
header{letter-spacing:.18em;color:#52f5ec;font-weight:800}h1{font-size:clamp(36px,6vw,76px);margin:.2em 0}
p{line-height:1.6;color:#c7bada}input{position:absolute;opacity:0}label{display:inline-block;cursor:pointer;padding:10px 18px;border-radius:22px;background:#30154b;margin:6px}
input:checked+label{background:#ff55cd;color:#09060f}input:focus-visible+label{outline:3px solid cyan}
section{display:none}#d1:checked~.d1,#d7:checked~.d7,#d30:checked~.d30{display:block}
article{display:flex;flex-wrap:wrap;gap:2em;padding:2em;background:linear-gradient(115deg,#30154b,#151024);border-radius:16px;margin:1em 0}
b{display:block;color:#52f5ec;font-size:2em}div{overflow:auto}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
td,th{text-align:right;padding:12px;border-bottom:1px solid #352640;position:relative}th{color:#ff9ae3}td:first-child,th:first-child{text-align:left;min-width:130px}span{position:absolute;right:0;bottom:0;height:3px;background:#52f5ec}
</style><header>HEAVY MOOSE / ARTIST REPORT</header><h1>The Listening Room</h1>
<p>Private snapshot through ${escape(today)} UTC. Includes today so far. Opens include reloads. A listen requires 30 seconds of playback or 90% of a shorter song. Missing events can appear as zeros.</p>
<p>Errors count media failures, including retries. Hidden means the page was in the background. A suspended browser can stop silently.</p>`+
  [1,7,30].map(n=>'<input type="radio" name="range" id="d'+n+'" '+(n===7?'checked':'')+'><label for="d'+n+'">'+(n===1?'Today':n+' days')+'</label>').join('')+
  [1,7,30].map(n=>{
    const {totals:t,songs,albums,daily}=summarize(rows,n,today);
    return '<section class="d'+n+'"><article>'+[[t.open,'App opens'],[t.start,'Starts'],[t.listen,'Listens'],[t.error+t.background_error,'Media errors'],[t.background_error,'While hidden']].map(([v,k])=>'<aside><b>'+v+'</b>'+k+'</aside>').join('')+
      '</article>'+table('Songs',songs)+table('Albums',albums)+table('Daily activity',daily,true)+'</section>';
  }).join('');
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const data=JSON.parse(fs.readFileSync(0,'utf8'));
  const rows=data[0]?.results??data;
  if(!Array.isArray(rows)||rows.some(r=>typeof r.day!=='string'))throw Error('Expected daily rows');
  process.stdout.write(dashboard(rows));
}
