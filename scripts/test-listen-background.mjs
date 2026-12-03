import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Execute the shipped handlers, with controlled event ordering. This models delayed browser events;
// it does not model Android power management or prove physical locked-phone playback.
const app=fs.readFileSync(new URL('../listen/app.js',import.meta.url),'utf8');
function harness(){
  const log=[];
  const audio={paused:false,ended:false,error:null,currentTime:20};
  const c=vm.createContext({audio,intent:'playing',internalPause:0,recovery:null,
    navigator:{mediaSession:{playbackState:'playing'}},
    diag:()=>{},supersede:()=>log.push('supersede'),persist:()=>{},syncPlayer:()=>{},
    skip:()=>{log.push('advance');audio.ended=false;audio.paused=false;audio.currentTime=0;}});
  const pause=app.slice(app.indexOf('  audio.onpause=()=>{'),app.indexOf('  audio.onerror=()=>{'));
  const ended=app.slice(app.indexOf('  audio.onended='),app.indexOf('  audio.onplay='));
  vm.runInContext(pause+'\n'+ended,c);
  return {c,audio,log};
}
test('a delayed pause event cannot pause a newer playing source',()=>{
  const {c,audio}=harness();audio.onpause();
  assert.equal(c.intent,'playing');assert.equal(c.navigator.mediaSession.playbackState,'playing');
});
test('late ended after explicit Pause or Stop cannot start the next recording',()=>{
  for(const intent of ['paused','stopped']){
    const {c,audio,log}=harness();c.intent=intent;audio.ended=true;audio.paused=true;audio.onended();
    assert.deepEqual(log,[]);assert.equal(c.intent,intent);
  }
});
test('stale or duplicate ended cannot skip a currently playing recording',()=>{
  const {audio,log}=harness();audio.onended();assert.deepEqual(log,[]);
  audio.ended=true;audio.paused=true;audio.onended();audio.onended();
  assert.deepEqual(log,['advance']);
});
test('natural pause/ended pairs advance four times without timers',()=>{
  const {c,audio,log}=harness();
  for(let i=0;i<4;i++){
    audio.paused=true;audio.ended=true;audio.onpause();assert.equal(c.intent,'playing');audio.onended();
  }
  assert.equal(log.filter(x=>x==='advance').length,4);
});
test('an actual external pause while not ended is respected',()=>{
  const {c,audio,log}=harness();audio.paused=true;audio.onpause();
  assert.equal(c.intent,'paused');assert.equal(c.navigator.mediaSession.playbackState,'paused');
  audio.onended();assert(!log.includes('advance'));
});
