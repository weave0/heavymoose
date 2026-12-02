# Listening Room — physical Android test checklist

Automated headless Chromium gates (scripts/e2e-listen.mjs) cover decoding of every MP3, playback, seeking
over HTTP byte ranges, Shuffle everything, continuous play across a track end, next/previous, favorites,
playlists, collection backup export/import on a fresh profile, a 412x915 touch layout and Chrome's own PWA
installability check. They cannot prove the items below, which need a real phone. Run them against the
HTTPS preview first, then once more on https://listen.heavymoose.com after production deploy.

Device: any Android 10+ phone with current Chrome; Bluetooth headphones or a car head unit for section D.
Record phone model, Android version, Chrome version, network (Wi-Fi / cellular) and pass/fail per line.

## A. Install
1. Open the URL in Chrome. Tap **Get the app**. Either the native install sheet appears or the guide explains *⋮ → Install app / Add to Home screen*.
2. Install. Home-screen icon is the Heavy Moose mark (not a blank or screenshot tile) and the label reads "Listening Room".
3. Launch from the icon: opens standalone (no address bar), dark theme colour, no "Get the app" button.
4. Force-stop Chrome, relaunch from the icon with airplane mode ON: app shell opens with the offline/"needs internet" behaviour, no crash. Turn data back on and press Play: streaming resumes.

## B. Playback on cellular
5. On cellular (Wi-Fi off) start **Shuffle everything**. First audio within ~3 s.
6. Drag the timeline to ~90% of a 7:59 track (e.g. Word, Dark Cloud Circuit "Black Glass Surf"): playback resumes there within ~2 s.
7. Let a track finish: next one starts without a tap. Repeat for 3 consecutive tracks.
8. Play one song from each of the seven new albums (Double T Moose, Argh, Dark Cloud Circuit, December in July, Nebulous Breakfast, Yippee Ki-Yay, Word) and from 80s Maybe Included / Knock Knock: all play.

## C. Lock screen and background
9. Lock the screen during playback: audio continues for at least 2 tracks (auto-advance while locked).
10. Lock-screen / notification media card shows title, artist, album art; play/pause, next and previous work.
11. Switch to another app (Maps, camera) for 1 minute: audio continues; return to the app: timeline is in sync.
12. Receive (or place) a phone call: music pauses; after hanging up, press play: resumes at the same position.

## D. Bluetooth / car
13. Connect Bluetooth headphones: play/pause and next/previous buttons on the headset control the app.
14. Disconnect Bluetooth mid-song: playback pauses (does not blast from the phone speaker). Reconnect and press play: resumes.
15. In a parked car (Bluetooth or USB audio): track title appears on the head unit where supported; steering-wheel next works.
    Note: a PWA is not an Android Auto media app; no album browsing on the car screen is expected.

## E. Library persistence
16. Like 3 songs, create a playlist with 2 songs, close the app (swipe away), relaunch: likes, playlist, queue and last song are restored.
17. **Your collection → Export**: a JSON file downloads (no music inside). On a second browser/profile or phone, **Import** it: likes and playlists appear.
18. Confirm no song offers a download button and Chrome's *⋮ → Download* is not offered for songs inside the app UI.

## F. Layout
19. Portrait and landscape: no sideways scrolling on Discover, an album page, Liked songs, Playlists, Queue, Collection.
20. Full-screen player: controls reachable with one thumb; text not clipped under the notch/gesture bar.

Report failures with the step number, screenshot/screen recording and device details. Items 9–15 depend on
the phone's battery optimisation and Chrome version; if background playback stops, retry with
*Settings → Apps → Chrome → Battery → Unrestricted* and note both results.

## G. Playback-intent acceptance (station-4) — physical devices required

Before each section: **Your collection → Playback diagnostics → Record** on. After each section:
**Export diagnostics**, name the file `<section>-<phone>-<date>.json`, then **Clear**. The log records only
what the browser exposes (play/pause/ended/error/stalled/online/visibility and which app command ran). It
cannot tell whether a command came from a steering wheel, headset or lock screen, so write the physical
source in your notes next to the time.

21. **60+ minutes locked on cellular** (Wi-Fi off, screen locked, Shuffle everything): continuous music; note
    every gap > 5 s with the clock time. Expect no skipped songs; a lost connection shows "reconnecting"
    and resumes the same song at the same point.
22. **Parked, controls**: Next, Previous, Play/Pause from the car/headset/lock screen, 5x each, including
    rapid Next-Next-Previous. The last command wins; no song starts by itself after Pause.
23. **Bluetooth only** (headphones or car Bluetooth, Android Auto off): repeat 22. Disconnect mid-song:
    playback pauses and stays paused; reconnect and press Play: same song and position.
24. **Android Auto** (separately, USB or wireless): repeat 22. **Discovery/browsing**: note what Android Auto
    shows. A PWA is not an Android Auto media app, so no album browsing is expected; the native app work
    is a separate workstream. Record whether the now-playing card and transport controls appear.
25. **Navigation prompts**: run Google Maps guidance; music ducks or pauses for prompts and returns by
    itself only if Android resumes it. Note the behaviour; the app must not fight the prompt.
26. **Calls**: receive a call mid-song: music pauses and does NOT resume on its own after the call unless
    Android resumes it; press Play: same position.
27. **Another media app**: start YouTube Music/Spotify/podcast: Listening Room pauses and stays paused
    (Android's selected media session is respected). Switch back and press Play: same song.
28. **Pause during an interruption**: start a call or another app, press Pause in the Listening Room
    notification, end the interruption: it stays paused.
29. **Network recovery**: toggle airplane mode for 10 s, then 60 s, mid-song (screen locked): resumes the
    same song at the same point after the connection returns, or shows "Connection lost… Tap Play to
    resume at m:ss" after the short retries; never jumps to a different song.
30. **Natural endings**: Shuffle (no repeats in a session), Repeat one (same song), Play album with
    "Keep the music going" off (stops after the last song) and on (continues).
