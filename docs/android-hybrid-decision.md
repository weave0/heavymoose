# Android hybrid architecture — decision (2026-12-03)

**Decision: Option B now — native Media3 engine with the native screen restyled in the After Dark
brand. Option A (After Dark web UI in a WebView driving the native engine) is deferred until the web
app has a player-adapter seam; it is not safe to build today.**

## The problem being solved
The browser Listening Room keeps a song playing while the phone is locked, but the *next* song depends
on the browser delivering `ended`, JavaScript choosing the next track, swapping `audio.src` and calling
`play()` while Android may be freezing the page, moving audio focus or forgetting which app owns the
media session (the car's Next then wakes Amazon Music). A native `MediaLibraryService` + ExoPlayer
playlist removes every one of those steps from the transition: the next item is already queued and
pre-buffered inside the service process, and ExoPlayer advances gaplessly with no Activity, WebView or
JavaScript involved. Both options below keep that engine; they differ only in the screen.

## Options assessed
| | A: After Dark web UI in a WebView, all playback via a JS→native bridge | B: native UI restyled After Dark |
|---|---|---|
| Next-track reliability | Same engine (native) — *if* the UI is a pure remote | Same engine (native) |
| What it takes | `listen/app.js` (684 lines) owns the queue, shuffle, recovery, `planNext`, Media Session and the `<audio>` element in one state machine. A pure-remote mode means forking or refactoring that file so queue/transport/state come from the bridge, plus bundling the UI in the APK (WebViewAssetLoader) and a locked-down `@JavascriptInterface` | Restyle ~400 lines of native UI; no second state machine |
| Risk of a JS-dependent transition creeping back | High: any code path left using the web queue (e.g. `planNext`, `ended` handlers) silently reintroduces the failure we are removing | None |
| Drift | Web UI ships often (station-11 → …); an in-app fork drifts from production | Visual parity is manual but small |
| Security | JS bridge must reject non-asset origins, never load remote script with the bridge attached | No bridge |
| Visualize/Watch | Works (they use requestAnimationFrame and YouTube iframes, not the audio element) | Not in the native screen yet (Watch opens the web Listening Room) |

**Why B:** the owner's priority is reliable listening first. A is attractive for visual parity but,
done safely, it requires an upstream refactor of `listen/app.js` into "UI ⇄ player adapter" (one
adapter for `<audio>`, one for the Android bridge) released through the normal Listening Room release
path — a web change with its own testing, which this Android pass must not make. Building A on a fork
today would put a second queue state machine next to the native one, the exact class of bug (stale
queue, JS-driven transition) we are eliminating.

## Path to A later (recommended sequence)
1. Web: extract a `PlayerAdapter` interface from `app.js` (play/pause/seek/setQueue/next/prev, state
   events) with the current `<audio>` implementation; no behaviour change; ship and verify on web.
2. Android: serve the same `listen/` build from APK assets via `WebViewAssetLoader`
   (`https://appassets.androidplatform.net/`), inject a `NativePlayerAdapter` that forwards to the
   `MediaBrowser`; the web queue is never consulted in-app; bridge only on the asset origin.
3. Keep this native screen as the fallback until the WebView screen passes the same Doze/locked suites.

## What 0.2.0-test ships
- Native Media3 engine (unchanged design): `MediaLibraryService`, ExoPlayer playlist with gapless
  transitions, no-repeat shuffle cycles, network recovery, audio focus via ExoPlayer, playback resumption.
- After Dark: launcher/adaptive icon from `brand/src/app-icon.png`, palette #09060F/#181025/#30154B/
  #FF55CD/#52F5EC/#A66CFF, brand artwork on notification/lock screen/car when a release has no cover.
- Full live catalog (196 songs, catalog release `196-22ht06`, 15 releases with recordings of 39), incl.
  the app-exclusive Mooseium (tagged APP EXCLUSIVE); track IDs unchanged; downloads stay off.
- Local diagnostics with a share sheet (see `docs/android-test-evidence.md`).

## Since 0.2.0-test
- 0.2.1-test: Android 15 draws apps edge to edge (targetSdk 35), which hid the After Dark header under the
  action bar; the screen now has no action bar (⋮ menu in the header) and pads for the system bars.
- 0.2.2-test: in-app updates from the public download page (`docs/android-distribution-and-updates.md`).
  Distribution is the consumer path only: listeners (and the owner) download from
  listen.heavymoose.com/android/ and update inside the app; no adb or private installs.
