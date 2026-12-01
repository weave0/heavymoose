# Listening Room PWA — media-session behaviour on Android (investigation)

Scope: `listen/app.js`, `listen/player.mjs`, `listen/sw.js` on `feat/listening-room` at 76bf1df (production
deployment e2497470). Nothing in the PWA was changed by this investigation.

## How the PWA plays today

| Concern | Implementation | Where |
|---|---|---|
| Audio | One `<audio id="audio" preload="metadata">`; `audio.src` swapped per song | index.html:68, app.js:53-60 |
| Advance | `audio.onended = () => skip(1, true)` → `playTrack(next)` sets `src` and calls `play()` in the same task | app.js:416-417, 42-70 |
| Pre-warm | ~25 s before the end, `planNext()` fetches the first 512 KB of the next song (`Range: bytes=0-524287`) | app.js:76-89, 412 |
| Media Session | `MediaMetadata` (title/artist/album/512px cover), `playbackState`, `setPositionState` once per second; handlers for play, pause, stop, nexttrack, previoustrack, seekto, seekbackward, seekforward | app.js:71-75, 209-210, 433-443 |
| Session keep-alive hack | The `pause` that precedes `ended` is ignored so `playbackState` stays `playing` across the gap | app.js:418-424 |
| Network retry | One automatic retry 1.5 s after a `MEDIA_ERR_NETWORK`, via `setTimeout` | app.js:425-432 |
| Queue | `player.mjs` (`nextId`, no-repeat `shuffleSeen`, `reconcileRelease`, continuous `extendQueue`) | player.mjs |
| Persistence | `localStorage` on change, every 3 s of `timeupdate`, on `pagehide`/`visibilitychange` | app.js:12, 413, 484-485 |
| Service worker | Shell only; audio and Range requests bypass it | sw.js:8 |

## Why real phones and cars still misbehave

These are properties of Chrome-on-Android and Android's media routing, not bugs that another web patch can
remove.

1. **The page is not a media service.** In Chrome, background playback is kept alive by Chrome's own media
   notification service *while an element is actually playing*. At a song boundary the element ends,
   the renderer must run JavaScript (`onended` → `skip` → `playTrack`) and open a new network stream. With the
   screen off, Android may already have frozen or throttled the renderer (Doze, app standby, OEM battery
   managers, Chrome's background-tab freezing). If that JavaScript or the new request does not run in time,
   the next song never starts — the observed "stops after the current song". The keep-`playing` hack helps
   Chrome keep the notification but cannot guarantee the renderer gets CPU or network.
2. **JavaScript timers are throttled in the background.** The network retry (`setTimeout(…,1500)`) and the
   `timeupdate`-driven pre-warm/persist logic depend on a page that the OS is trying to stop. Intensive timer
   throttling can delay timers by up to a minute after several minutes hidden.
3. **Media-button routing falls through to another app.** Android sends a media key (headset, steering wheel,
   AVRCP from a car) to the *media button session* — the most recently active playing session. When Chrome's
   session is paused, stopped, destroyed (tab discarded, notification swiped, renderer killed) or simply
   between songs, there may be no eligible session. Android then delivers the key to the **last app that
   registered a media button receiver** — typically Amazon Music, Spotify or YouTube Music — which starts
   *its* playback. A website cannot register a `MediaButtonReceiver`, so it can never be that fallback.
   This matches the report that steering-wheel Next opens Amazon Music.
4. **No playback resumption.** Native apps implement playback resumption (Android 11+ media controls,
   Bluetooth "play" after reconnect). A web page has no entry point the system can start, so after the tab is
   gone the car's Play key cannot bring Heavy Moose back.
5. **No Android Auto.** Android Auto only lists apps that export a `MediaBrowserService` and declare
   `com.google.android.gms.car.application` media support. A PWA can show metadata over Bluetooth AVRCP but
   cannot appear in the car's media app list or offer album browsing (already noted in
   `docs/listening-room-android-qa.md` item 15).
6. **Shared-tab hazards.** The PWA shares Chrome's process with every other tab and with Chrome's own memory
   pressure handling; Chrome may also hand media focus to another tab that starts audio.

## What the native app changes

The native app (`android/`, see `docs/android-native-architecture.md`) moves the entire queue into a Media3
`ExoPlayer` running inside a `mediaPlayback` foreground service with wake and Wi-Fi locks
(`C.WAKE_MODE_NETWORK`). Song boundaries are handled by ExoPlayer's playlist (gapless, next item buffered
before the current one ends) with no JavaScript, WebView, timer or Activity involved; media keys reach a
`MediaSession` that stays active between songs; a manifest `MediaButtonReceiver` plus
`onPlaybackResumption` make Heavy Moose a legitimate fallback target after the service has stopped; and a
`MediaLibraryService` exposes the library to Android Auto.

## Recommendations for the PWA (not applied)

The PWA is unchanged by this initiative. If desired later, low-risk improvements are: tell Android listeners
that the native app exists for car and locked-phone listening, and keep the existing note that Android Auto
browsing needs the native app. No production change should be made until the native app passes the
physical acceptance checklist.
