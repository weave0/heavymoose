# Native app — physical phone and parked-vehicle acceptance checklist (0.1.1-test)

Everything in `docs/android-test-evidence.md` ran on Android **emulators (SIMULATED)**. These steps are the
physical proof. The original in-car incident (steering-wheel Next starting Amazon Music) stays **unresolved
until it is observed not to happen on the actual phone and head unit**. Android Auto stays **unproven** until
section E passes in the car.

**Build:** install `heavymoose-listening-room-0.1.1-test.apk` and check its SHA-256 against
`SHA256SUMS.txt`. It is signed with the same owner test key as 0.1.0-test, so it installs **as an update**
(likes, playlists and queue are kept). Do not install the CI debug APK over it — that one has a different
signature and Android will refuse it or require uninstalling first.

**Record once:** phone model, Android version, Android Auto app version, car make/model/year (or head unit),
battery setting for Heavy Moose (leave the default first).
**After every section:** ⋮ → *Export diagnostics* → save it (name it after the section, e.g. `C-calls.txt`).
A section is not complete until its export saved successfully; a "failed" message is itself a result to report.

## A. Install and update (phone)
1. Install the APK over 0.1.0-test (allow "Install unknown apps" for the file manager). Expect "App updated",
   not a signature error. Open it: version line shows 0.1.1-test; songs/albums count shown.
2. ⋮ → Export collection backup → save. Then ⋮ → Import collection backup → pick that file → confirm.
   Expect "Collection restored" (or a clear error) — never silence. **Export diagnostics.**

## B. Locked phone on cellular — 60 minutes minimum
3. Wi-Fi **off**, mobile data on. Tap **Shuffle everything**. Lock the phone.
4. Leave it locked **at least 60 minutes**, no touching. Pass: continuous music, every change of song happens
   by itself (≈15+ natural transitions), no song repeated, no gap over ~2 s. **Export diagnostics**
   (the `transition … "reason":"auto"` lines are the natural transitions).

## C. Interruptions and network (phone, locked where possible)
5. Navigation: start Google Maps directions; prompts lower the music, which keeps playing.
6. Phone call: have someone call. Music holds during the call and **resumes by itself** after hang-up.
7. **Explicit pause during a call:** call again; during the call open Heavy Moose — the button shows **Ⅱ**
   (Pause). Tap it. Hang up. Pass: music **stays paused**; the button shows ▶.
8. Another media app: play something in YouTube/Spotify. Heavy Moose stops and **stays stopped** after the
   other app pauses. ▶ in Heavy Moose resumes it.
9. Network recovery: while playing, airplane mode **on for 60 s**, then off. Pass: the **same song**
   continues (from the buffer or from where it stalled), nothing skipped.
10. **Explicit pause during a network outage:** airplane mode on; wait until the music stops; tap **Ⅱ** in the
    app; airplane mode off; wait 1 minute. Pass: no sound starts by itself.
11. Long pause: pause, lock, wait **15 minutes**, press ▶ on the lock screen. Same song, same place.
    **Export diagnostics.**

## D. Bluetooth only — no Android Auto (car in Park, or Bluetooth headphones)
Do this with Android Auto **not** running (unplug USB / turn wireless Android Auto off for this section).
12. Pair/connect, start Shuffle everything, confirm the car shows title/artist.
13. **Repeated controls:** steering-wheel **Next ×20** (one press per ~2 s), **Previous ×5**,
    **Play/Pause ×5**. Every press acts on Heavy Moose; **no other app (Amazon Music etc.) starts**. Note the
    count of any press that did something else.
14. Disconnect (turn the car off, or switch Bluetooth off) while playing: music pauses, never blasts from the
    phone speaker. Reconnect: the car's ▶ resumes Heavy Moose.
15. Explicit pause from the wheel during a phone call through the car: stays paused after the call.
    **Export diagnostics.**

## E. Android Auto (car in Park)
16. First time only (sideloaded test build): Android Auto settings → tap *Version* ~10× → ⋮ →
    *Developer settings* → **Unknown sources** on; *Customise launcher* → Heavy Moose ticked.
17. **Discovery:** Heavy Moose appears in the car's media app list with its icon.
18. **Browsing:** Home (Shuffle everything, Liked songs, playlists), **Albums** → an album → its songs,
    **Songs** (A–Z). Start a song from an album: it plays; the album then continues into the library.
19. Now-playing screen shows title, artist and cover; touch ⏭ ⏮ ⏯ work.
20. **Repeated controls:** steering-wheel **Next ×20**, **Previous ×5**, **Play/Pause ×5** — every press
    on Heavy Moose, no other media app activates.
21. Navigation prompt (Android Auto Maps) ducks; a call through the car holds then resumes; an explicit
    Pause during the call stays paused; picking another media app on the car screen stops Heavy Moose.
22. Disconnect and reconnect Android Auto: Heavy Moose is still the media source and resumes on ▶.
23. 30+ minutes of driving-equivalent playback under Android Auto with only natural transitions.
    **Export diagnostics.**

## F. Reporting
For any failure: the step number, the time, what you pressed, what happened, and the diagnostics export from
that section with the device details above. Diagnostics stay on the phone until you export them; they hold
track IDs, button/controller names and timings — no account, location, contacts or Bluetooth addresses.
