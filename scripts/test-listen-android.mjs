// Android download page + update manifest (static checks; the build re-checks the staged APK itself).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);const {readManifest}=require('./listen-android.cjs');
const page=fs.readFileSync(new URL('../listen/android/index.html',import.meta.url),'utf8');
test('latest.json is a valid update manifest for the signed app',()=>{
  const m=readManifest(new URL('../listen/android/latest.json',import.meta.url));
  assert.equal(m.packageName,'com.heavymoose.listen');
  assert.equal(m.signerSha256,'80551ec833c9215dd746e846c1f64899a1047d8e3eada67709d96a45e474b92c','owner test-signing identity');
  assert.ok(m.size<25*1024*1024);
});
test('download page shows version, size, SHA-256 and signer, and passes the CSP (no inline script/style)',()=>{
  for(const k of ['VERSION_NAME','VERSION_CODE','SIZE_MB','SIZE_BYTES','SHA256','SIGNER_COLON','APK_FILE'])assert.ok(page.includes('{{'+k+'}}'),k);
  assert.ok(!/<script/i.test(page)&&!/\sstyle=/i.test(page)&&!/<style/i.test(page));
  assert.ok(!/heavymoose\.com\/(?!$)/.test(page.replace(/listen\.heavymoose\.com/g,'')),'no links into the main site');
});
test('the Listening Room links to the Android page; Android visitors get it first in the Get the app dialog',()=>{
  const html=fs.readFileSync(new URL('../listen/index.html',import.meta.url),'utf8'),js=fs.readFileSync(new URL('../listen/app.js',import.meta.url),'utf8');
  assert.match(html,/id="install-android"[^>]*hidden><a class="android-download" href="\.\/android\/"/);assert.match(html,/href="\.\/android\/">Android app/);
  assert.match(js,/\$\('#install-android'\)\.hidden=!isAndroid\(\)/);assert.match(js,/if\(installPrompt&&!isAndroid\(\)\)\{invokeNativeInstall\(\);return;\}/);
});
