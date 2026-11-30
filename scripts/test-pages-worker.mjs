// Routing regression tests for the Pages _worker.js (no HTMLRewriter needed:
// the mocked assets are plain text, so the homepage promo passes them through).
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../_worker.js';
import { isHomepagePath } from '../workers/heavymoose-release-notice.mjs';

const env = { ASSETS: { fetch: async req => new Response('asset ' + new URL(req.url).pathname, { headers: { 'content-type': 'text/plain' } }) } };
const get = path => worker.fetch(new Request('https://heavymoose.com' + path), env, {});

test('internal paths are not served', async () => {
  for (const p of ['/workers/heavymoose-release-notice.mjs', '/workers/', '/Workers/x.mjs', '/scripts/sync-youtube-library.js', '/_worker.js', '/wrangler.toml', '/package.json']) {
    assert.equal((await get(p)).status, 404, p);
  }
});

test('public pages pass through to assets without aliasing', async () => {
  for (const p of ['/', '/?utm_source=x', '/videos', '/videos.html', '/music', '/video-wiggle-pit-it']) {
    const r = await get(p);
    assert.equal(r.status, 200, p);
    assert.equal(await r.text(), 'asset ' + p.split('?')[0], p);
  }
});

test('homepage detection ignores query strings by design', () => {
  assert.ok(isHomepagePath('/'));
  assert.ok(isHomepagePath('/index.html'));
  assert.ok(!isHomepagePath('/videos'));
  assert.ok(!isHomepagePath('/workers/heavymoose-release-notice.mjs'));
});
