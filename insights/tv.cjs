const {chromium} = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname,'../listen');
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN});
  try {
    const page = await browser.newPage({serviceWorkers:'block'});
    const errors=[], events=[];
    // Exercise the real queue and media element without network access or artist files.
    const wav=Buffer.alloc(44+8000*2*8);
    wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
    wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
    wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);
    wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
    wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!=='https://listen.heavymoose.com')return route.abort();
      if(url.pathname==='/api/room-event'){
        events.push(route.request().postDataJSON());
        return route.fulfill({status:204});
      }
      if(url.pathname.endsWith('.mp3'))return route.fulfill({contentType:'audio/wav',body:wav});
      const file=path.join(root,url.pathname==='/'?'index.html':url.pathname);
      if(!fs.existsSync(file))return route.abort();
      return route.fulfill({path:file,...(file.endsWith('.mjs')?{contentType:'text/javascript'}:{})});
    });
    page.setDefaultTimeout(3000);
    await page.goto('https://listen.heavymoose.com/?tv=1');
    const active=()=>page.evaluate(()=>document.activeElement.textContent);
    const press=k=>page.keyboard.press(k);
    await page.waitForSelector('#room-tv[open]');
    assert.equal(await page.locator('.tv-list button').count(),require('../listen/catalog.json').tracks.length);
    assert.match(await active(),/^1 /);
    await press('ArrowDown');assert.match(await active(),/^2 /);
    await press('ArrowLeft');assert.equal(await active(),'Play');
    await press('ArrowRight');assert.equal(await active(),'Next');
    await press('ArrowDown');assert.match(await active(),/^2 /);
    const start=page.waitForRequest(r=>r.url().endsWith('/api/room-event') && r.postDataJSON().kind==='start');
    await press('Enter');
    assert.equal((await start).postDataJSON().track,require('../listen/catalog.json').tracks[1].id);
    await press('ArrowLeft');await press('Enter');
    await page.waitForFunction(()=>document.querySelector('#audio').paused);
    await press('ArrowRight');await press('ArrowRight');await press('Enter');
    assert.equal(await page.locator('#room-tv[open]').count(),0);
    await page.evaluate(()=>location.hash='library');
    await page.locator('[data-counts]').uncheck();
    await page.reload();
    await page.waitForSelector('#room-tv[open]');
    assert.deepEqual(events.map(e=>e.kind),['open','start']);
    assert.deepEqual(errors,[]);
    console.log('TV focus, remote navigation, exit and persistent opt-out passed');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
