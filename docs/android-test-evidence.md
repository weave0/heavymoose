# Native Android app — test evidence (2026-12-01)

**Legend.** **SIMULATED** = Android emulator (AVD `hm34`, Android 14 / API 34, google_apis x86_64, WHPX, on
WeaverASUS, playing the live `https://listen.heavymoose.com` catalog over the network). **PHYSICAL** = a real
phone / car. **No physical-device test has been run yet.** Android Auto is **not production-proven**.

Build under test: `heavymoose-listening-room-0.1.0-test.apk` (release, test-signed; versionName 0.1.0-test,
minSdk 26, targetSdk 35, compileSdk 36). SHA-256 values are in `SHA256SUMS.txt` next to the APK and in the PR.
Raw evidence (JUnit XML/HTML reports, logcat, diagnostics exports) is kept outside Git at
`C:\Users\brett\hm-release\android\evidence\emulator-2026-12-01\` and uploaded by CI as artifacts.

Automated suites:
- Unit (JVM/Robolectric): 26/26 pass — `CatalogTest`, `QueueLogicTest`, `NetworkRecoveryTest`, `LibraryTreeTest`.
- Instrumented (`connectedDebugAndroidTest`, emulator): 10/10 pass.
- Shell e2e (`android/scripts/emulator-e2e.sh`): discovery, media-button session, GSM call, extended locked run.

| # | Brief verification item | Result | Evidence |
|---|---|---|---|
| 1 | All 178 songs discoverable and playable | **PASS (SIMULATED)** | `CatalogPlayabilityTest`: all 178 live tracks prepared, decoded and seeked near the end by ExoPlayer (≈645 min of audio, 0 failures). `BrowseAndAutoPathTest`: Songs tab lists 178. |
| 2 | Shuffle Everything includes the complete catalog | **PASS (SIMULATED)** | `BrowseAndAutoPathTest`: `hm:shuffle-all` queue = 178 unique IDs equal to the catalog set; `QueueLogicTest`: no-repeat cycle, reshuffle on wrap with no immediate repeat. |
| 3 | Playback continues with the screen locked | **PASS (SIMULATED)** | `LockedScreenPlaybackTest` (screen off, no Activity, service foreground). e2e extended locked run: see "Extended locked run" below. Physical 60-min test: checklist B6 — **NOT RUN**. |
| 4 | Consecutive transitions need no interaction | **PASS (SIMULATED)** | `LockedScreenPlaybackTest`: 3 automatic transitions while locked; e2e locked run counts `transition` diagnostics events with reason AUTO. |
| 5 | Bluetooth Next/Previous/Play/Pause control Heavy Moose | **PASS (SIMULATED)** / PHYSICAL NOT RUN | `MediaButtonTest`: KEYCODE_MEDIA_* via `input keyevent` (screen on) and `cmd media_session dispatch` (screen off, same path AVRCP uses), incl. 12× repeated Next; e2e confirms Heavy Moose is the system media-button session. Real AVRCP / steering wheel: checklist D16, D22. |
| 6 | Android Auto recognizes Heavy Moose | **PARTIAL (SIMULATED protocol only)** — DHU **BLOCKED** | Manifest declares `com.google.android.gms.car.application` + `automotive_app_desc.xml` (media) and exports `android.media.browse.MediaBrowserService`; `cmd package query-services` lists `com.heavymoose.listen.playback.PlaybackService`. DHU (`extras;google;auto`) is installed, but the Android Auto app cannot be installed on the emulator without a Play-signed-in image, so the DHU had nothing to connect to. Needs a physical phone with Android Auto + *Unknown sources*. |
| 7 | Albums and songs browsable via car media UI | **PASS (SIMULATED protocol)** / car **NOT RUN** | `BrowseAndAutoPathTest` browses root → Home/Albums/Songs → album → songs through both the Media3 `MediaBrowser` and the platform `android.media.browse.MediaBrowser` (the legacy protocol Android Auto uses), then `playFromMediaId`. 14 playable albums, artwork via `content://com.heavymoose.listen.artwork`. |
| 8 | Navigation prompts, calls, competing media apps | **PASS (SIMULATED)** | `AudioFocusTest`: navigation-style transient-can-duck → ducks, keeps playing; transient loss (call) → pauses then resumes; permanent loss (another media app) → stops and stays stopped. e2e: real emulator GSM call (`adb emu gsm call/cancel`) suppressed and restored playback. |
| 9 | Cellular interruptions recover, no unwanted playback or skips | **PASS (SIMULATED)** | `NetworkInterruptionTest` (3): outage mid-song resumes the **same** song (no skip); user pause during outage stays paused after recovery; short drop absorbed by the 60–240 s buffer. `NetworkRecoveryTest` covers the 10-min auto-resume limit. Real dead zones: checklist C14. |
| 10 | Catalog additions without a new APK | **PASS (SIMULATED)** | `CatalogMigrationTest` (MockWebServer 163 → 178 songs): refresh keeps the current song/position; the new songs join the unplayed remainder of the running shuffle cycle. App refreshes on start, when stale (6 h) and from the menu. |
| 11 | Web playback and production audio unchanged | **PASS** | Branch diff vs `feat/listening-room` adds only `android/`, `.github/workflows/android.yml` and five `docs/android-*` / PWA-findings docs — no PWA, Worker, Pages or audio file changed. Production `catalog.json` SHA-256 `54f4d72e…19e21` identical before (15:04 CT) and after (15:53 CT) the work; `listen.heavymoose.com` and `heavymoose.com` return 200. CI guard fails the build if audio or keystores are committed. |

## Extended locked run (e2e, SIMULATED)
Run 15:52–16:08 CT on the final debug build (SHA-256 `531bac7f…c47ea9`, same sources as the test APK):
cold start → *Shuffle everything* → Home → GSM call (playback suppressed, then focus restored) → screen off
15 min with no app in the foreground → **4 automatic song transitions, session still PLAYING, 0 problems
(no player errors, no skipped tracks, no automatic pauses)** → `PASS`. The app was confirmed discoverable as a
`MediaBrowserService` and the system media-button session. A first attempt at 15:50 CT stopped at the discovery
step because the script's grep pattern was wrong (the service was listed); the pattern was fixed and the run
repeated. The physical 60-minute locked test is still required (checklist B6).

## CI
GitHub Actions `Android (native Listening Room)`: job 1 (unit tests, debug APK + test APK, guard against
audio/keystores, artifact upload) and job 2 (reactivecircus emulator API 34: `connectedDebugAndroidTest` +
`emulator-e2e.sh`, evidence artifact). The first run's emulator job failed before any test ran: Maven Central
returned HTTP 429 (rate limit) while resolving dependencies, which is unrelated to the code. The workflow now
pre-resolves dependencies with retries and de-duplicates push/PR runs (a second attempt failed only because
`--offline` blocked the test-runner plugin download; that flag was removed). **Run 46758132652 (commit 065790e) passed
both jobs** — unit tests, APK build, all 10 instrumented tests and the e2e script on a GitHub-hosted API 34
emulator (SIMULATED): https://github.com/weave0/heavymoose/actions/runs/46758132652 (artifacts:
`heavymoose-listening-room-debug-apk`, `unit-test-reports`, `emulator-test-evidence`).

The same 10 instrumented tests were re-run on WeaverASUS's `hm34` emulator against the final sources
(16:15 CT): 10/10 pass.


## Corrective pass for PR #17 review (0.1.1-test) — status 2026-12-02

| Item | Reproduced (before fix) | Fix | Automated test | Result so far |
|---|---|---|---|---|
| (a) Pause label `playWhenReady`, action `isPlaying` | Code path: while buffering, suppressed by a call or waiting for the network, the button showed Pause but called `prepare()+play()` | Label and action both use `playWhenReady && state != ENDED` (`MainActivity.showsPause`) | `PhoneUiPauseTest` (UiAutomator presses the real button during a call and during a network outage) | **failed before; passes after** on API 34 and 35 (exact signed APK) |
| (b) Picker result before MediaBrowser reconnect | Code path: `onActivityResult` runs right after `onStart`; `command()` returned silently while the browser future was pending; write errors threw on the UI thread | `withBrowser` waits for the connection; every failure is reported; diagnostics export falls back to local data | `PickerRaceTest` (replays onStop→onRestart→onStart→onActivityResult; export, import, diagnostics, unwritable destination) | **failed before; passes after** on API 34 and 35 (exact signed APK) |
| (c) Albums list stale after catalog change | Code path: the screen never subscribed, so `notifyChildrenChanged(ALBUMS)` reached nobody | Subscribes to `hm:albums`, reloads on `onChildrenChanged`; service accepts subscriptions | `AlbumsRefreshTest` (fixture catalog gains an album while the screen is open) | **failed before; passes after** on API 34 and 35 (exact signed APK) |
| (d) Fresh import drops continuous play | **Reproduced on JVM:** `CollectionImportTest.freshImportAdoptsContinuousAndPlaybackPreferences` FAILS on commit "regression tests … (before fixes)" (`AssertionError: continuous play preference from the backup`) | `adoptImported` keeps the merged `continuous`/`volume`; service updates its `continuous` field | `CollectionImportTest` (JVM) + `ImportPreferenceTest` (through the service) | JVM: **fails before, 28/28 pass after**; ImportPreferenceTest failed before, passes after on API 34 and 35 |

New verification (all SIMULATED once run): `BufferExhaustionTest` (recording streamed through a local
server at half its bitrate so the buffer really empties mid-song, then a 45 s dead zone; must resume the
same song from the stall point), `ShuffleWrapTest` (two full no-repeat cycles with natural endings),
strict `emulator-e2e.sh` (every check required; throttled real-network dead zone; long pause resumed by a
media key; process death then controller-only start with no Activity; installed-binary hash check), CI
emulator matrix API 34 + 35. Test hooks are gated by `BuildConfig.TEST_HOOKS` so the suites can run on the
signed 0.1.1-test binary itself.

### Results on WeaverASUS, 2026-12-02 (SIMULATED devices: Windows emulators hm34 = API 34, hm35 = API 35)

**Before the fixes** (63b0444 debug build + the same tests, hm34), each failed for its genuine reason:
`PhoneUiPauseTest` (button said Pause, press started playback), `PickerRaceTest` (picker result dropped while the
browser reconnected), `AlbumsRefreshTest` (new album never appeared), `ImportPreferenceTest` (continuous play
lost on fresh import); plus the JVM `CollectionImportTest` failure above. Evidence: `before-api34-*.txt`.

**Exact binary under test** — `heavymoose-listening-room-0.1.1-test.apk` (versionCode 2), built from c47e1cd
and rebuilt byte-identically at 3ad239a/6be08a9:
- SHA-256 `670986873021593d23905090b7b9bd4b6bca76515f5add85db01f1cfef61961e`
- signer certificate SHA-256 `80551ec833c9215dd746e846c1f64899a1047d8e3eada67709d96a45e474b92c` (the 0.1.0-test identity)
- installs as an update over 0.1.0-test on API 34 and 35; every run records the installed APK hash read
  back from the device, and it matched the hash above in every run.

| Suite (on that exact APK) | API 34 | API 35 |
|---|---|---|
| Instrumented, all classes (incl. PhoneUiPause, PickerRace, AlbumsRefresh, ImportPreference, ShuffleWrap, BufferExhaustion, AudioFocus, Locked, MediaButton, NetworkInterruption, CatalogMigration, BrowseAndAutoPath) | **OK (20 tests)** | **OK (21 tests)** incl. `BackgroundFocusPolicyTest` |
| Strict e2e (`emulator-e2e.sh`, every check required, app-ops reset) | **PASS** — 15 min locked, call, 45 s dead zone, 12 min pause + media key, process death + controller-only start | **PASS** — 10 min locked, call, 45 s dead zone, 11 min pause + media key, process death + controller-only start |

API 34 instrumented suite re-run with the final test APK (`final2-api34-full.txt`): OK (20 tests).
CI run 46988988648 on 912e290: build-and-unit-test, emulator-instrumented (34) and (35) — all **success**
(CI builds its own debug APK; it is not an update for the owner-signed test release).

Found and fixed during these runs: a catalog refresh requested while another was running was silently
dropped (c47e1cd: queued and rerun). On API 35 the platform refuses audio focus to a background app whose
play request does not follow a user interaction (`AS.HardeningEnforcer: Focus request DENIED`); in-process
test controllers therefore get the `TAKE_AUDIO_FOCUS` app-op on API 35+, and the real path is tested without
it: `BackgroundFocusPolicyTest` (system media-button play from the background starts playback) and the
e2e (app-ops reset; media-key resume after a long pause and controller-only start after process death).
Two e2e defects were fixed on the way (912e290): the position helper read the session's *buffered*
position, and the process-death check did not allow the system restarting the sticky service in a new
process. The e2e "buffer ran dry" gate was moved to `BufferExhaustionTest`: `adb emu network speed` did not throttle
the emulator link (110 s at "32 kbps" without a stall) and the app buffers up to 240 s.

Still unproven (physical only): Bluetooth head unit, Android Auto (unproven), real calls and cellular
hand-offs, OEM battery management, 60 min locked on a real phone. The original vehicle incident remains
unresolved until it is observed on the actual phone and head unit.

## 0.2.0-test — 2026-12-03 (SIMULATED devices: Windows emulators, API 34 and API 35)

**Binary:** `heavymoose-listening-room-0.2.0-test.apk`, versionCode 3, built from f83b72e
- SHA-256 `087b9976af10b5911646bcd92ed87630538d293ac839519ad518d18db33902ef`
- signer certificate SHA-256 `80551ec833c9215dd746e846c1f64899a1047d8e3eada67709d96a45e474b92c` (unchanged identity)
- installs as an update over 0.1.1-test on API 34 and 35; installed hash read back from each device = the hash above in every run.

| Suite (exact APK) | API 34 | API 35 |
|---|---|---|
| Unit (JVM) | 29/29 pass (incl. live 2026-12-03 catalog snapshot: 196 songs, release `196-22ht06`, Mooseium app-exclusive 18 songs, stable IDs, downloads off) | — |
| Instrumented, all classes | **OK (21 tests)** | **OK (22 tests)** (+ BackgroundFocusPolicyTest) |
| — CatalogPlayabilityTest (live) | 196/196 songs prepare + seek near end; release 196-22ht06 | same |
| — AudioFocusTest | nav prompt keeps playing; call pauses then resumes; another media app → pause and stays paused; resumes only on user Play | same |
| — DiagnosticsCoverageTest | power_state (Doze, battery saver, unrestricted, standby bucket), media_streams, transitions with doze/interactive, share-sheet report | same |
| Doze + locked, real network (`doze-transitions.sh`, 12 transitions, 20 s skim) | **PASS**: 12/12 automatic transitions, screen off, deep IDLE in 24/24 samples, 12/12 transitions logged with `doze:true`, 0 player errors, 0 automatic pauses | **PASS**: same numbers |
| Strict e2e (`emulator-e2e.sh`: locked window, call, network dead zone + recovery, 11 min pause + media key, process death + controller-only resume) | **PASS** with 15 min locked (4 automatic transitions; attempt 1 with 5 min fell inside the 8-min song word-01, so 0 transitions — no errors) | **PASS** with 5 min locked; 0 player errors / automatic pauses |

Diagnostics added: `doze`, `battery_saver`, `power_state` (on service start and every screen-off),
`media_streams` (count of active media streams — other apps' playback shows up here; Android does not
reveal which app), `doze`/`interactive` on every transition, `diagnostics_shared`. Media-session
ownership is visible through `controller_connected`/`media_button` (package of the controller: phone UI,
Bluetooth via system, `com.google.android.projection.gearhead` for Android Auto); reading other apps'
sessions would need a notification-listener permission, which the app deliberately does not ask for.

Still unproven (physical only): real phone locked for 60 min on cellular, Bluetooth buttons, Android
Auto (unproven), steering-wheel Next, OEM battery managers. The vehicle incident stays unresolved until
observed on the owner's phone and head unit.

## 0.2.1-test — 2026-12-03 (SIMULATED devices) — header fix only

`heavymoose-listening-room-0.2.1-test.apk`, versionCode 4, from b09da86, SHA-256
`65b9b7543adb2d8476318f9ebbfbe49cd12ac6c6c734f61941361e7c5e6eab47`, same signer. Updates over 0.2.0-test on API 34 and 35.
Unit 29/29 · instrumented API 34 OK (21) / API 35 OK (22) · Doze 12/12 automatic transitions, IDLE 24/24,
0 errors on both · e2e API 35 PASS (5 min locked, call, dead zone, 11 min pause, process death).
Screenshot `evidence\native-0.2.1-2026-12-03\ui-api35.png`: After Dark header visible below the status bar.

## 0.2.2-test — 2026-12-03 (SIMULATED devices) — in-app updates

`heavymoose-listening-room-0.2.2-test.apk`, versionCode 5, from 8704442, 5,066,189 bytes, SHA-256
`4720b5701a31eff3893cf8f5010b1306733420352011c0e2c50581d0352057d5`, signer `80551ec8…b92c` (unchanged).

| Suite | API 34 | API 35 |
|---|---|---|
| Unit (JVM) | 35/35 (adds UpdateManifestTest) | — |
| Instrumented | OK (21 tests) | OK (22 tests) |
| Doze + locked, 12 transitions | PASS: 12/12, IDLE 24/24, 0 errors | PASS (see `evidence\native-0.2.2-2026-12-03`) |
| In-app update flow (`update-flow.sh`, local server) | **PASS** | **PASS** |

Update flow details: tampered SHA-256 refused; foreign-signed APK (debug key, correct SHA-256, higher
versionCode) refused; missing "install unknown apps" permission → explanation + Android setting; genuine
versionCode 5 → 6 (same signer) verified, Android installer "Do you want to update this app?" confirmed,
`INSTALL_SUCCEEDED`, installed bytes = served APK. Requests: `User-Agent: HeavyMooseListen`, `Cache-Control`,
Host, Connection, Accept-Encoding only. Evidence `C:\Users\brett\hm-release\android\evidence\update-flow-2026-12-03\`.

## 0.2.3-test — 2026-12-03 (SIMULATED devices) — background update notification

`heavymoose-listening-room-0.2.3-test.apk`, versionCode 6, from 42bb6cf, 5,406,277 bytes, SHA-256
`97a44d7c8584c2c1865e66682dd25ccfa65f434f08292a62c0c38b2a3232ded8`, signer `80551ec8…b92c` (unchanged).
This is the APK in the download-page candidate.

| Suite | API 34 | API 35 |
|---|---|---|
| Unit (JVM) | 35/35 | — |
| Instrumented | OK (21 tests) | OK (22 tests) |
| Doze + locked, 12 transitions | PASS: 12/12, IDLE 24/24, 0 errors | PASS: 12/12, IDLE 24/24, 0 errors |
| Update notification (`update-notify.sh`, local server) | **PASS** | **PASS** |

Update notification details (0.2.3 vc 6 → test build 0.2.4 vc 7, same signer): with music PLAYING the
periodic WorkManager job was force-run through JobScheduler → "Heavy Moose update available" posted on the
silent "App updates" channel (importance 2); playback still PLAYING, no audio-focus loss, nothing downloaded
by the worker; a repeat run for the same versionCode posted nothing; tapping the notification opened the
in-app flow → SHA-256 + signer verified → Android installer confirmed → versionCode 7 installed; ⋮ →
Update notifications off removed the periodic job and on restored it. Requests carried only User-Agent,
Cache-Control, Host, Connection, Accept-Encoding. Evidence
`C:\Users\brett\hm-release\android\evidence\update-notify-2026-12-03\` and `…\native-0.2.3-2026-12-03\`.

## 0.2.4 — 2026-12-04 (SIMULATED devices: Windows emulators, API 34 and API 35) — first PUBLIC build, no test hooks

Two APKs come from the same source (d2c4cc3, scripts 2873bba/e28346e), both versionCode 7 and both signed by `80551ec8…b92c`:

| Build | File | Size | SHA-256 | Shipped? |
|---|---|---|---|---|
| PUBLIC (`TEST_HOOKS=false`) | `heavymoose-listening-room-0.2.4.apk` | 5,404,313 B | `b55dd5fba1382f2ef6e7a141e4fad026c49dd2a785beeec70224e89450991a37` | yes (listen.heavymoose.com/android/) |
| PRIVATE (`-PhmTestHooks=true`) | `…-0.2.4-testhooks-EMULATOR-ONLY.apk` | 5,406,201 B | `52d585247affb6f75a680dcef4291a4bb4cabb99dd4b3c9a9f670d25fe74cbef` | never |

**Binary review of the public APK** (dexdump of the app classes, manifest, network config):
- None of the hook strings or APIs appear (the hook build has them).
- The leftover test-named stubs have empty bodies.
- No cleartext/loopback exception in the network config.
- Not debuggable.
- PackageInstaller usage is the standard session API only.

**Units:** 35/35 debug and 35/35 release.

**Emulator results:**

| Suite | APK | API 34 | API 35 |
|---|---|---|---|
| Instrumented | public | OK (22) | OK (23) |
| Instrumented | hooks | OK (22) | OK (23) (see note) |
| update-flow vc7 → vc8, tampered and foreign refused | hooks | PASS | PASS |
| update-notify (silent, no interruption, dedupe, tap → verify → installer) | hooks | PASS | PASS |
| Hook-free update path: 0.2.3-test → PUBLIC 0.2.4 through the in-app verifier and PackageInstaller (foreign vc7 refused) | public | PASS | PASS |
| public-check | public | PASS | PASS |
| Doze, 12 real-length transitions while locked | public | PASS 12/12 (deep IDLE 281/281) | PASS 12/12 (deep IDLE 250/252) |

- On the public APK, the hook-only instrumented tests are skipped by `Assume`, and `TestHooksGateTest` proves the overrides and test commands are inert.
- public-check proves:
  - The installed APK is b55dd5fb.
  - 0 loopback requests after the test launch extras, the leftover override and "Check for updates".
  - AUTOPLAY is ignored and there is no HMDiag output.
  - A forced update check reached production over HTTPS. Before publish it is `Rejected: manifest is not JSON`, because production /android/latest.json is still the HTML fallback.

**Instrumented hook-build note (API 35):** one rerun was invalid. The system killed the app mid-run with `REQUEST_INSTALL_PACKAGES changed`, an appop left over from the update-flow runs on the same emulator; it was not an app crash. After uninstalling the app and test package, the clean run passed: OK (23).

**Fixes found during the run (script-only, no app change):**
- Git-bash path conversion broke `uiautomator dump /sdcard/ui.xml`. The chains now export `MSYS_NO_PATHCONV=1`.
- public-check counted requests as `0\n0`, because `grep -c` prints 0 and exits 1, and `|| echo 0` added a second 0. Fixed in e28346e.

**Not tested:** a physical phone, Bluetooth, steering-wheel buttons, Android Auto (still unproven), cellular, OEM battery managers. The vehicle incident is unresolved until it is observed on the real phone and head unit.
