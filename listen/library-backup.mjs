import {restore} from './player.mjs';

export const BACKUP_FORMAT = 'gfv-listening-room-collection';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_CHARS = 1024 * 1024;

const union = (first, second, limit=10000) => [...new Set([...first,...second])].slice(0,limit);

// Export preferences and catalog IDs only. Audio, filenames, tokens and browser data stay out.
export function createLibraryBackup(state, tracks, now=new Date()) {
  const saved=restore(JSON.stringify(state),tracks);
  return JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt:now.toISOString(),
    collection: {
      likes:saved.likes,
      playlists:saved.playlists,
      queue:saved.queue,
      recent:saved.recent,
      current:saved.current,
      time:saved.time,
      shuffle:saved.shuffle,
      repeat:saved.repeat,
      continuous:saved.continuous,
      volume:saved.volume
    }
  },null,2)+'\n';
}

export function mergeLibraryBackup(raw, current, tracks) {
  if(typeof raw!=='string'||raw.length>MAX_BACKUP_CHARS)
    throw Error('This is not a supported Listening Room backup (1 MB maximum).');
  let payload;
  try{payload=JSON.parse(raw);}catch{throw Error('The backup is not valid JSON.');}
  if(!payload||payload.format!==BACKUP_FORMAT||payload.version!==BACKUP_VERSION||
      !payload.collection||typeof payload.collection!=='object'||
      !Array.isArray(payload.collection.likes)||!Array.isArray(payload.collection.playlists))
    throw Error('This file is not a compatible Listening Room collection backup.');
  const previous=restore(JSON.stringify(current),tracks);
  const incoming=restore(JSON.stringify(payload.collection),tracks);
  const fresh=!previous.current&&!previous.queue.length&&!previous.likes.length&&!previous.playlists.length;
  const playlists=previous.playlists.map(p=>({...p,ids:[...p.ids]}));
  for(const entry of incoming.playlists) {
    const existing=playlists.find(p=>p.id===entry.id);
    if(existing)existing.ids=union(existing.ids,entry.ids);
    else if(playlists.length<30)playlists.push({...entry,ids:[...entry.ids]});
  }
  const state={
    ...previous,
    likes:union(previous.likes,incoming.likes),
    playlists,
    recent:union(previous.recent,incoming.recent,30),
    queue:previous.queue.length?previous.queue:[...incoming.queue],
    upNext:previous.upNext,
    shuffleSeen:previous.shuffleSeen,
    current:previous.current||incoming.current,
    time:previous.current?previous.time:incoming.time,
    shuffle:fresh?incoming.shuffle:previous.shuffle,
    repeat:fresh?incoming.repeat:previous.repeat,
    continuous:fresh?incoming.continuous:previous.continuous,
    volume:fresh?incoming.volume:previous.volume
  };
  // Scrub unknown track IDs and stale history once more, including newly merged playlists.
  const safe=restore(JSON.stringify(state),tracks);
  const claimed=[
    ...(payload.collection.likes||[]),
    ...(payload.collection.queue||[]),
    ...(payload.collection.recent||[]),
    ...payload.collection.playlists.flatMap(p=>Array.isArray(p?.ids)?p.ids:[])
  ];
  const available=new Set(tracks.map(t=>t.id));
  const skipped=claimed.filter(id=>!available.has(id)).length;
  return {
    state:safe,
    summary:{
      addedLikes:safe.likes.length-previous.likes.length,
      addedPlaylists:safe.playlists.length-previous.playlists.length,
      restoredQueue:fresh&&safe.queue.length>0,
      skippedUnknownTrackReferences:skipped,
      wasMerged:!fresh
    }
  };
}
