# Android app: $0 distribution and in-app updates (design + implementation)

**Status (December 3, 2026, 7:50 PM CT):** implemented and tested on emulators; the download page is in a
Listening Room **preview candidate** waiting for independent validation. **Nothing is in production.**
heavymoose.com is not changed. No store registration, accounts, subscriptions or telemetry.

Owner direction (t31u): no adb or direct installs by us. The owner installs the app the way every
listener will: download it from the public page, then update it from inside the app.

## 1. Download page: https://listen.heavymoose.com/android/

- Part of the Listening Room Pages project (`heavymoose-listen`), shipped only through the verified release
  path: `-Prepare` (freeze one candidate) → `-Preview` (pages.dev branch, full verification) → owner's
  independent validation → `-Publish` (production, verified with no waiver, automatic rollback on failure).
- Source: Listening Room branch `feat/listen-android-download` (from production commit 727a085).
  - `listen/android/index.html` — static page (no scripts, passes the room's CSP): Download button, version,
    size, release date, SHA-256, signing-certificate fingerprint, package name, how to check both, plain
    sideload steps (allow "install unknown apps" for the browser, Play Protect "Install anyway"), how updates
    work, what is and is not proven (Android Auto not yet proven in a car), and that diagnostics never leave
    the phone unless the listener shares them.
  - `listen/android/latest.json` — the single source of truth (also the in-app update manifest):
    `schema, packageName, versionCode, versionName, url (file next to it), sha256, size, signerSha256, minSdk, released, notes`.
  - `scripts/listen-android.cjs` (called by `build-listen.cjs`) — copies the signed APK from the **Git-ignored**
    `assets/android/` folder, refuses unless its size and SHA-256 equal `latest.json`, and fills the page's
    fields. The release verifier hashes the APK like every other file, so preview and production checks
    prove the served APK byte for byte (type `application/vnd.android.package-archive`).
  - Visibility: on Android, the room's **Get the app** button always opens its dialog, led by a
    **Get the Android app ↓** button (the web-app install option stays below it); everyone has an
    **Android app ↓** link in the sidebar note. The web app is unchanged otherwise.
  - `_headers`: `latest.json` `no-cache`; APK `Content-Disposition: attachment`.
- Hosting: the APK is 5,066,189 bytes (4.8 MiB), under Cloudflare Pages' 25 MiB per-file limit, so it is
  served from listen.heavymoose.com at $0. GitHub Releases is not needed (the app also accepts
  `https://github.com/weave0/heavymoose/releases/download/...` URLs if a later APK outgrows Pages).
- Not in Git: the APK, the keystore and its passwords. Only metadata (`latest.json`) is committed.

## 2. In-app updates (Android 0.2.2-test, versionCode 5 and later)

| Step | Behaviour |
|---|---|
| When | On app launch, at most once every 24 h, or **⋮ → Check for updates** |
| Request | One GET of `https://listen.heavymoose.com/android/latest.json`, headers only `User-Agent: HeavyMooseListen`, `Cache-Control: no-cache` (+ Host/Connection/Accept-Encoding). No IDs, no cookies, no version or device model, nothing posted. Logged only in the local diagnostics ring. |
| Offer | Only if `packageName` matches, `signerSha256` equals the installed app's certificate, `versionCode` is higher and the APK URL is on `https://listen.heavymoose.com/android/` (or the weave0/heavymoose GitHub Releases path). Banner: "Update available: <version>" + **Update**. |
| Download | Only after the listener taps Update; size capped at the manifest size; streamed SHA-256. |
| Verify | SHA-256 must equal the manifest; `PackageManager.getPackageArchiveInfo` must show the same package, the exact new versionCode and **the same signing certificate as the installed app**. Anything else is deleted and reported ("signed by a different certificate", "SHA-256 mismatch"). |
| Install | `PackageInstaller` session; Android shows its own "Do you want to update this app?" dialog and the listener confirms. First time, Android requires "Allow from this source" for Heavy Moose; the app explains and opens that setting. Android re-checks the signature itself. |
| Permission | `REQUEST_INSTALL_PACKAGES` (needed for any self-updating app outside Play). |

Code: `android/app/src/main/java/com/heavymoose/listen/update/` (`UpdateManifest.kt`, `Updater.kt`,
`InstallResultReceiver`), banner and menu in `MainActivity`. Test-only hook (TEST_HOOKS builds): a
loopback manifest URL via the `com.heavymoose.listen.TEST_UPDATE_MANIFEST` extra; loopback APK URLs are
accepted only when the manifest itself came from loopback, and the signer check still applies.

## 3. Evidence (SIMULATED devices: emulators API 34 and 35, local server over `adb reverse`)

`android/scripts/update-flow.sh` — PASS on both APIs (19:30 CT), evidence
`C:\Users\brett\hm-release\android\evidence\update-flow-2026-12-03\`:
1. Tampered APK (manifest SHA-256 wrong) → refused "SHA-256 mismatch"; still versionCode 5.
2. APK signed by another certificate (debug key `c19f1b67…`, correct SHA-256, higher versionCode) → refused
   "signed by a different certificate"; still versionCode 5.
3. "Install unknown apps" not yet allowed → app explains and opens Android's setting.
4. Genuine next version (versionCode 6, same signer) → downloaded, SHA-256 + signer verified, Android's
   installer dialog ("Do you want to update this app?" — Cancel / Update) confirmed → `INSTALL_SUCCEEDED`,
   versionCode 6, installed bytes = the served APK.
5. Server log: requests carried only User-Agent `HeavyMooseListen`, Cache-Control, Host, Connection, Accept-Encoding.
Unit: `UpdateManifestTest` (host allow-list, malformed manifests, signer/version policy, daily throttle).

## 4. Releasing a new Android version (runbook)

1. Bump `versionCode`/`versionName`, build the owner-signed release (`android/README.md`), verify with
   `apksigner verify --print-certs` (certificate must be `80551ec8…b92c`), run the emulator suites.
2. Copy the APK into the Listening Room worktree's Git-ignored `assets/android/`; update
   `listen/android/latest.json` (versionCode, versionName, url, sha256, size, released, notes); commit.
3. `publish-approved-listening-room.ps1 -Prepare` → `-Preview` → owner validates the preview → `-Publish`.
   Installed apps see the update within a day (or at once via Check for updates).
4. Keep the previous APK file name out of the new release only after production is verified (old links 404 by design).

## Rules
1. Only owner-signed builds with the pinned certificate are published; the CI debug APK never is.
2. The keystore stays offline on the owner's PC; never in Git, CI or Cloudflare.
3. Test builds keep `-test` in the version name and the page says it is a test version.
4. Linking from heavymoose.com is a separate, later decision (not part of this work).
