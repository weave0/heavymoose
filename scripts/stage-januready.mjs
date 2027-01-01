// node scripts/stage-januready.mjs <extracted album folder> <new output folder> <YYYY-MM-DD>
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {watchCatalog} from '../listen/watch-catalog.mjs';
const [source,out,date]=process.argv.slice(2);
assert(source && out && date && !fs.existsSync(out),'Supply source, fresh output and release date');
assert.equal(new Date(date).toISOString().slice(0,10),date);
const read=name=>JSON.parse(fs.readFileSync(new URL('../listen/'+name+'.json',import.meta.url)));
const rows=read('staging/januready'), catalog=read('catalog'), pins=read('media-assets');
assert.equal(rows.length,7);
assert(!catalog.albums.some(a=>a.id==='januready'));
const album={id:'januready',artistId:'heavy-moose',title:'Januready',year:date.slice(0,4),releaseDate:date,genre:'Independent',appExclusive:true,exclusiveReleaseNumber:2,cover:'./assets/images/listen/januready.webp',expectedTracks:7,tracks:[]};
const files=rows.map((row,i)=>{
  const number=String(i+1).padStart(2,'0');
  assert.equal(row.file,number+' '+row.title+'.mp3');
  assert.equal(path.basename(row.file),row.file);
  const bytes=fs.readFileSync(path.join(source,row.file));
  assert.equal(bytes.length,row.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),row.sha256);
  const dest='assets/audio/listen/heavy-moose/januready/'+number+'.mp3';
  assert(!pins.some(p=>p.sha256===row.sha256||p.path===dest));
  pins.push({path:dest,bytes:bytes.length,sha256:row.sha256});
  const id='heavy-moose-januready-'+(i+1);
  assert(!catalog.tracks.some(t=>t.id===id));
  album.tracks.push(id);
  catalog.tracks.push({id,title:row.title,albumId:album.id,artistId:album.artistId,src:'./'+dest,downloadAllowed:false,metadataStatus:'artist-approved'});
  const matches=watchCatalog.videos.filter(v=>v.title===row.title);
  if(matches.length===1&&!matches[0].trackId)Object.assign(matches[0],{trackId:id,connection:'title-match'});
  return {dest,bytes};
});
catalog.albums.unshift(album);
fs.mkdirSync(out);
function write(name,data){
  const file=path.join(out,name);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,data,{flag:'wx'});
}
write(album.cover.slice(2),fs.readFileSync(new URL('../assets/images/listen/januready.webp',import.meta.url)));
for(const f of files)write(f.dest,f.bytes);
write('listen/catalog.json',JSON.stringify(catalog,null,2)+'\n');
write('listen/media-assets.json',JSON.stringify(pins,null,2)+'\n');
write('listen/watch-catalog.mjs','export const watchCatalog='+JSON.stringify(watchCatalog)+';\n');
console.log('Partial release overlay only. Confirm date before full build.',catalog.tracks.length,catalog.albums.length,pins.length);
