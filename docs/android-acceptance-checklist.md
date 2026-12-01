# Native app — physical phone and parked-vehicle acceptance checklist

Everything in `docs/android-test-evidence.md` marked **SIMULATED** ran on an Android emulator. These steps
are the physical proof. Android Auto must not be described as production-proven until section D passes in a
real car.

Record for each run: phone make/model, Android version, Android Auto app version, car make/model/year (or
head unit), connection (USB / wireless Android Auto / Bluetooth only), network (Wi-Fi / cellular), and
pass/fail with the time of any failure. Keep *Playback diagnostics* on and export the report after each
section (⋮ → Export diagnostics).

## A. Install (phone)
1. Install `heavymoose-listening-room-0.1.0-test.apk` (allow "Install unknown apps" for the browser/Files app
   used). Icon "Heavy Moose" appears.
2. Open it: "178 songs · 14 albums" (or the current count); Albums list shows every playable release.
3. Settings → Apps → Heavy Moose → Battery: leave at the default (Optimised) for the first run — the
   foreground media service should not need "Unrestricted". Note the setting used.
4. Android 13+: allow notifications if asked (media controls appear regardless on most phones).

## B. Phone, locked screen
5. Tap **Shuffle everything**. Lock-screen card shows title, artist, album art, ⏮ ⏯ ⏭.
6. Lock the phone. **Extended locked-screen test: leave it locked for at least 60 minutes (≈12–15 songs)**
   on cellular with Wi-Fi off. Pass = continuous music, no gap longer than ~2 s between songs, no song
   repeated. Note the songs heard (or read them from the diagnostics `transition` events).
7. While locked: lock-screen ⏭ ×5, ⏮ ×2, ⏸ and ▶. Each acts on Heavy Moose.
8. Swipe the app away from Recents while playing: music continues; notification stays.
9. Pause, wait 15 minutes with the screen off, press ▶ on the lock screen: resumes the same song.
10. Reboot the phone. Do not open the app. Press ▶ on Bluetooth headphones or the media resumption card:
    Heavy Moose resumes the saved queue (playback resumption).

## C. Interruptions (phone)
11. Navigation: start Google Maps navigation; spoken prompts duck the music, which continues.
12. Incoming call: music pauses on ring; after hanging up it resumes by itself at the same point.
13. Another music app: play something in YouTube/Spotify — Heavy Moose stops and **stays stopped** after the
    other app pauses. Press ▶ in Heavy Moose: it resumes.
14. Cellular dead zone (or airplane mode for 30 s then off while playing): the song continues from the
    buffer or resumes the **same** song when the signal returns. Airplane mode for >10 min: when the signal
    returns nothing starts by itself; ▶ resumes the same song.
15. Pause, enable airplane mode, disable it: no sound starts on its own.

## D. Bluetooth and parked vehicle (car must be in Park)
16. Bluetooth only (no Android Auto): connect, start Shuffle everything. Car display shows title/artist.
    Steering-wheel **Next ×20** (one press per ~2 s) and **Previous ×5**: every press changes the Heavy
    Moose song; **no other app (Amazon Music etc.) starts**. Then Pause/Play from the wheel or head unit.
17. Turn the car off and on (Bluetooth disconnect/reconnect) while playing: music pauses on disconnect (never
    blasts from the phone speaker). After reconnect, the car's ▶ resumes Heavy Moose.
18. Android Auto (USB or wireless). First time only, because this is a sideloaded test build:
    Android Auto settings → tap *Version* ~10× → ⋮ → *Developer settings* → enable **Unknown sources**;
    then Android Auto settings → *Customise launcher* → tick Heavy Moose. (In-app: ⋮ → *Android Auto setup*.)
19. Heavy Moose appears in the car's media app list with its icon.
20. Browse on the car screen: **Home** (Shuffle everything, Liked songs, playlists), **Albums** (grid with
    covers) → an album → its songs, **Songs** (A–Z). Start a song from an album: that album plays, then
    continues into the rest of the library.
21. Car now-playing screen shows title, artist, album art; touchscreen ⏭/⏮/⏯ work.
22. **Repeated steering-wheel controls under Android Auto: Next ×20, Previous ×5, Play/Pause ×5.** Every
    press acts on Heavy Moose; no other media app activates.
23. Navigation prompt from Android Auto Maps: music ducks, continues.
24. Phone call through the car: music pauses, resumes after the call.
25. Voice: "Hey Google, play Knock Knock Merica on Heavy Moose" (optional; search is supported).
26. Extended parked/driving-equivalent run: leave Android Auto playing 30+ minutes; all transitions automatic.
27. Disconnect, reconnect: Heavy Moose remains the selected media source and resumes on ▶.

## E. Collection and catalog
28. ⋮ → Export collection backup → import that file in the web Listening Room (Your collection → Import):
    likes and playlists appear. And the reverse direction.
29. When a new album is published to listen.heavymoose.com: reopen the app (or wait ≤6 h) → song count
    increases; a running Shuffle everything includes the new songs without reinstalling.

## F. Reporting a failure
Note the step, the time, what you pressed and what happened; export diagnostics immediately (the last 3,000
events are kept) and attach it with the device details above.
