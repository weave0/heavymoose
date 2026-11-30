'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {catalogModel}=require('../shared/youtube-library.js');
const data=require('../assets/data/media-library.json');
const v=(id,title,publishedAt,extra={})=>({videoId:id,title,publishedAt,inChannelUploads:true,...extra});
test('public channel library is deduplicated and every upload can be found',()=>{
 const m=catalogModel(data.videos);const all=m.select();
 assert.equal(all.length,data.channelUploadCount);assert.equal(new Set(all.map(x=>x.videoId)).size,all.length);
 assert.equal(all[0].videoId,data.latestUploadVideoId);
 assert.ok(all.length>=24);
 for(let i=1;i<all.length;i++)assert.ok(Date.parse(all[i-1].publishedAt)>=Date.parse(all[i].publishedAt));
 assert.equal(m.select({scope:'official'}).length,all.filter(v=>v.inOfficialMusicVideosPlaylist===true).length);
 assert.equal(m.select({query:'no-such-video-zzzzzzzzzz'}).length,0);
});
test('search, filters and sorting handle duplicate, malformed and missing metrics safely',()=>{
 const rows=[v('aaaaaaaaaaa','Écho Cloud','2026-11-29',{youtubeViewCount:null,inOfficialMusicVideosPlaylist:true}),
 v('bbbbbbbbbbb','Home','2025-01-01',{youtubeViewCount:10,associatedReleaseTitle:'Cloud Music'}),
 v('ccccccccccc','Peace','2026-01-01',{youtubeViewCount:0,inOfficialMusicVideosPlaylist:true}),
 v('aaaaaaaaaaa','Duplicate','2026-12-01'),v('bad','Invalid','2026-11-30'),v('ddddddddddd','Excluded','2026-12-01',{inChannelUploads:false})];
 const m=catalogModel(rows);
 assert.equal(m.videos.length,3);
 assert.deepEqual(m.select({query:'echo cloud'}).map(x=>x.videoId),['aaaaaaaaaaa']);
 assert.equal(m.select({query:'cloud'}).length,2);
 assert.deepEqual(m.select({sort:'popular'}).map(x=>x.videoId),['bbbbbbbbbbb','ccccccccccc','aaaaaaaaaaa']);
 assert.equal(m.select({scope:'official',year:'2026'}).length,2);
 assert.deepEqual(m.years,['2026','2025']);
 assert.equal(m.select({sort:'oldest'})[0].videoId,'bbbbbbbbbbb');
});
