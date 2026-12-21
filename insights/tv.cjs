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
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!=='https://listen.heavymoose.com')return route.abort();
      if(url.pathname==='/api/room-event'){
        events.push(route.request().postDataJSON());
        return route.fulfill({status:204});
      }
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
    await press('ArrowRight');await press('ArrowRight');await press('Enter');
    assert.equal(await page.locator('#room-tv[open]').count(),0);
    await page.evaluate(()=>location.hash='library');
    await page.locator('[data-counts]').uncheck();
    await page.reload();
    await page.waitForSelector('#room-tv[open]');
    assert.deepEqual(events.map(e=>e.kind),['open']);
    assert.deepEqual(errors,[]);
    console.log('TV focus, remote navigation, exit and persistent opt-out passed');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
