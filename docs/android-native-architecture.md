# Heavy Moose Listening Room — native Android app: architecture

Branch `feat/android-native` · directory `android/` · package `com.heavymoose.listen` · test build 0.1.0-test.
The PWA, `listen/`, the Pages projects, the release Worker and all production audio are untouched.

## Goals → design

| Requirement | Design |
|---|---|
| Reliable locked-screen playback | Media3 `MediaLibraryService` (`PlaybackService`) as a `mediaPlayback` foreground service; ExoPlayer with `WAKE_MODE_NETWORK` (CPU + Wi-Fi locks while playing) |
| Song-to-song without UI | Whole queue is an ExoPlayer playlist; transitions are ExoPlayer `AUTO` transitions inside the service. No WebView, JavaScript, timers or Activity |
| Native controls | Media3 `MediaSession` + `DefaultMediaNotificationProvider` (title, artist, album, cover art, play/pause/next/previous, seek) on the lock screen and notification shade |
| Audio focus / interruptions | ExoPlayer `handleAudioFocus=true` (`USAGE_MEDIA`/`CONTENT_TYPE_MUSIC`): ducks for navigation prompts, pauses for calls and resumes after, stops for another media app and stays stopped; `handleAudioBecomingNoisy=true` pauses when Bluetooth/headphones disconnect |
| Bluetooth / hardware / steering-wheel buttons | MediaSession receives AVRCP and key events; `MediaButtonReceiver` in the manifest plus `onPlaybackResumption` restores the saved queue when a button arrives and the service is not running |
| Android Auto | Service exports `android.media.browse.MediaBrowserService` + `androidx.media3.session.MediaLibraryService`; `res/xml/automotive_app_desc.xml` (`<uses name="media"/>`); browse tree uses the car's standard templates (tabs, lists, grid) — no custom driving UI |
| Playback resumption & persistent queue | Queue, current song, position, shuffle cycle, repeat, likes, playlists saved to app-private storage on every transition/pause and every 10 s while playing |
| Don't hijack routing | The app only reacts to keys Android routes to it; it never requests focus while paused, never re-grabs focus after losing it permanently, and never auto-starts after another app played |

## Components (`android/app/src/main/java/com/heavymoose/listen/`)

- `catalog/Catalog.kt` — parses `https://listen.heavymoose.com/catalog.json`, resolves `src`/`cover` against
  the catalog URL, accepts only HTTPS on the Listening Room origin, keeps stable track IDs and
  `downloadAllowed`; `catalogRelease()` is a byte-for-byte port of `player.mjs` (unit-tested against Node).
- `catalog/CatalogRepository.kt` — network fetch with `Cache-Control: no-cache`, last verified catalog cached
  as metadata (~70 KB) so the library opens instantly and offline. Never audio.
- `queue/QueueState.kt` — the web app's persisted state shape and `restore()` rules; `Reconcile` is
  `reconcileRelease()`; `extendQueue()` for continuous play.
- `queue/ShuffleCycle.kt` — no-repeat cycles: a permutation of the whole queue that starts with the chosen
  song; a fresh permutation when a cycle completes; new songs join only the unplayed remainder.
- `queue/CollectionBackup.kt` — `gfv-listening-room-collection` v1 export/merge, identical rules to
  `listen/library-backup.mjs` (round-trips with the web app).
- `playback/PlaybackService.kt` — ExoPlayer + `MediaLibrarySession`, catalog refresh/migration, persistence,
  network recovery, diagnostics hooks, custom commands for the phone UI.
- `playback/HeavyMoosePlayer.kt` — `ForwardingPlayer` that logs each command with the controller package
  (Bluetooth/Auto/System UI/app) and starts shuffle cycles at the chosen song.
- `playback/LibraryTree.kt` — browse tree and selection rules.
- `playback/ArtworkProvider.kt` — serves covers as `content://` URIs (what Android Auto expects), downscaled
  JPEGs cached in the app cache. Images only.
- `playback/NetworkRecovery.kt`, `playback/SystemMonitors.kt` — see Reliability.
- `diag/Diagnostics.kt` — bounded local diagnostics (`docs/android-diagnostics.md`).
- `ui/MainActivity.kt` — a remote control connected through `MediaBrowser`, exactly like the car. Closing it
  never affects playback.

## Browse tree (car and phone)

```
Heavy Moose (root, 3 tabs)
├── Home ── ▶ Shuffle everything (N songs) · Liked songs · each saved playlist
├── Albums (grid) ── album ── ▶ songs (plays the album from that song, then continues into the library)
└── Songs ── ▶ every playable song A–Z (plays the whole library from that song)
```

Albums with no playable recordings (catalog-only releases) are not shown in the car. Search (voice "play X on
Heavy Moose") matches titles, albums and artists; an empty query starts Shuffle everything.

## Catalog refresh and queue migration (no new APK needed)

Refresh on service start, when the phone UI opens (if older than 60 s), when a network returns (if older
than 15 min) and every 6 h while the service runs. When the release fingerprint changes:

1. withdrawn recordings are removed from the queue;
2. changed titles/artwork/URLs are replaced in place (the playing song continues);
3. whole-library queues (Shuffle everything / Songs, or a legacy queue spanning ≥3 releases or repeat-all, as
   in `player.mjs`) gain every new song **in the unplayed part of the current shuffle cycle**; album and
   playlist queues are left as chosen;
4. the browse tree notifies connected browsers (the car list refreshes).

## Reliability engineering

- Deep buffer (60–240 s) so tunnels and cell handovers do not interrupt the song; loader retries ×8.
- Network errors never skip a song. The same song is retried at the same position when a network returns
  (and every 10 s). Sound resumes automatically only if the listener still wanted playback and the outage was
  under 10 minutes; otherwise it reconnects paused. An explicit pause during the outage always wins.
- Non-network failures (404, undecodable) skip to the next song at most 3 times in a row, and are logged.
- Diagnostics distinguish explicit user pauses (with source) from automatic ones (`audio_focus_loss`,
  `audio_becoming_noisy`, transient focus suppression).

## Privacy, cost, constraints

No accounts, analytics, ads, database server or remote telemetry; the only network calls are the catalog,
covers and audio on listen.heavymoose.com. No audio or recordings in the APK or in git. Release signing uses
a local keystore kept outside the repository. $0 recurring cost (GitHub-hosted Actions on a public repo).
No Google Play registration.
