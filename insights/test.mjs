import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {meter} from '../listen/room-tools.mjs';
import worker from './worker.mjs';
import catalog from '../listen/catalog.json' with {type:'json'};

test('skip, seek, pause, recovery, repeat and short tracks', () => {
  const audio = Object.assign(new EventTarget(), {duration:80, currentTime:0});
  let id='a';
  const events=[];
  const reset=meter(audio,()=>id,(kind,track)=>events.push(kind+track));
  function emit(name,t) { audio.currentTime=t; audio.dispatchEvent(new Event(name)); }
  emit('playing',0);emit('timeupdate',2);
  id='b';emit('playing',0);emit('timeupdate',10);emit('pause',10);
  emit('playing',10);emit('seeking',60);emit('timeupdate',60);emit('seeked',60);
  emit('timeupdate',79);assert.deepEqual(events,['starta','startb']);
  emit('timeupdate',80);emit('waiting',80);emit('playing',80);emit('timeupdate',80);
  reset();audio.duration=10;emit('playing',0);emit('timeupdate',9);
  assert.deepEqual(events,['starta','startb','listenb','startb','listenb']);
});

test('collector rejects unknown tracks and extra fields, deduplicates and expires receipts',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  const env={DB:{prepare(sql){return {bind:(...args)=>({run:()=>db.prepare(sql).run(...args)}),run:()=>db.prepare(sql).run()};}}};
  const origin='https://listen.heavymoose.com';
  const post=async(data,from=origin)=>{
    const body=JSON.stringify(data);
    return (await worker.fetch(new Request(origin+'/api/room-event',{method:'POST',body,
      headers:{Origin:from,'Content-Length':String(body.length),'Content-Type':'application/json'}}),env)).status;
  };
  const data={event:crypto.randomUUID(),kind:'listen',track:catalog.tracks[0].id};
  assert.equal(await post(data,'https://example.org'),403);
  assert.equal(await post({...data,track:'unknown'}),400);
  assert.equal(await post({...data,email:'x'}),400);
  assert.equal(await post(data),204);
  assert.equal(await post(data),204);
  assert.equal(await post({...data,event:crypto.randomUUID()}),204);
  assert.equal(db.prepare('select total from daily').get().total,2);
  db.exec("update receipts set day='2000-01-01'");
  await worker.scheduled(null,env);
  assert.equal(db.prepare('select count(*) n from receipts').get().n,0);
  assert.equal(db.prepare('select total from daily').get().total,2);
  db.exec(readFileSync(new URL('./report.sql',import.meta.url),'utf8'));
});

import {summarize,dashboard} from './dashboard.mjs';
test('private report groups albums, bounds UTC windows and escapes archived titles',()=>{
  const row={day:'2026-12-21',kind:'listen',track:catalog.tracks[0].id,total:3};
  const rows=[row,{...row,day:'2026-12-15'},{...row,day:'2026-12-14'},
    {...row,kind:'background_error',track:'<script>'}];
  const week=summarize(rows,7,row.day);
  assert.equal(week.albums[0].listen,6);
  assert.equal(week.songs[0].listen,6);
  assert.equal(week.totals.background_error,3);
  assert.equal(summarize(rows,1,row.day).totals.listen,3);
  assert.equal(summarize(rows,30,row.day).totals.listen,9);
  assert(!dashboard(rows,row.day).includes('<script>'));
  assert.match(dashboard([],row.day),/No song events/);
});
