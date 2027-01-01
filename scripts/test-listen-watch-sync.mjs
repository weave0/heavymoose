import test from 'node:test';
import assert from 'node:assert/strict';
import {verify} from './verify-watch-embeds.mjs';
import {isEmbedEligible} from '../listen/visual-experience.mjs';
const manifest={channelId:'official',sourceUpdatedAt:new Date().toISOString(),
  videos:Array.from({length:52},(_,i)=>({id:String(i).padStart(11,'0'),trackId:'song-'+i}))};
test('status refresh preserves links, filters foreign and private items and blocks unknown child status',async()=>{
  let batches=0;
  const next=await verify(manifest,'test',async url=>{
    batches++;
    const ids=new URL(url).searchParams.get('id').split(',');
    assert(ids.length<=50);
    return Response.json({items:ids.map(id=>({id,snippet:{channelId:+id===0?'other':'official'},
      status:{privacyStatus:+id===1?'private':'public',uploadStatus:'processed',embeddable:true,
        madeForKids:+id===2?undefined:+id===3}}))});
  });
  assert.equal(batches,2);
  assert.equal(next.videos.length,50);
  assert.equal(next.videos[0].trackId,'song-2');
  assert.deepEqual(next.videos.slice(0,3).map(v=>isEmbedEligible(v,next)),[false,false,true]);
});
test('API failures cannot renew the prior receipt',async()=>{
  await assert.rejects(verify(manifest,'test',async()=>new Response(null,{status:403})));
  await assert.rejects(verify(manifest,'test',async()=>Response.json({items:[]})));
  assert.equal(manifest.statusCheckedAt,undefined);
});
