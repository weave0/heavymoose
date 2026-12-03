# Idle-phone PWA playback follow-up

December 2, 2026 (America/Chicago). Candidate station-6, based on the released Mooseium
source `cb15b04f8b8056bf408bdd241ba2e0eaefee3518`. Production is deliberately unchanged.

## Report and scope

The owner confirmed the installed home-screen PWA stops after one Mooseium track while the
phone is idle. Exact phone model, browser version, battery policy, and a device event log are
not yet available. This is a candidate repair of demonstrated event-order defects, **not proof
of the physical phone's root cause or a claim that locked-phone playback is fixed**.

The deployed station-5 already contains Grok's explicit playback intent, bounded same-track
network recovery, direct ended-handler advance, catalog reconciliation, and local opt-in
diagnostics. Those changes are retained. Coordination is on PR #19; no parallel production
deployment or changes to Grok's original local checkout are authorized by this candidate.

## Demonstrated defects and repair

- The old pause handler accepted a queued pause even when the element was now playing. It
  changed intent and the Media Session to paused. Ignore that stale event based on the
  element's current paused state.
- The old ended handler advanced unconditionally. Delayed/duplicate events could skip a
  newer source or start music after an explicit Pause/Stop. Require playing intent, an
  actually ended element, and no active recovery before advancing.
- Request play() on the existing user-activated element before metadata, storage, and UI
  updates. Retain synchronous advancement without background timers or speculative fetches.
- Version the delivered script as station-6 and shell cache v10; show the loaded player
  version in Library / Playback diagnostics. Existing sessions need a normal close/reopen
  online to run new JavaScript. Catalog refresh alone does not replace the running script.

These are plausible contributors to background handoff failures. Browser/OS suspension or
autoplay denial on the owner's actual phone still needs evidence. Chrome documents both
user activation and Media Session behavior during loading:
https://developer.chrome.com/blog/media-session

## Validation and preservation

`node --test scripts/test-listen-background.mjs` executes the actual shipped event handlers
with controlled event ordering. Before the repair: 1 pass, 4 failures. After: 5 passes.
These are simulations, not physical-device tests.

The combined Node suite has 44 passing tests (31 existing app tests, eight artifact tests,
five new event-order tests). The 18 release-entry checks pass on Windows PowerShell 5.1
when given an explicit -ReleaseScript path. Its pre-existing default path expression fails
on this host; no release-script behavior was changed to work around that.

Real Chrome tests T7, T9, T10, T12, T14, T15 passed locally without an autoplay-policy override.
They cover repeat, shuffle, queue end/continuous behavior, catalog refresh, likes/playlists
and backup import/export, missing audio, simulated stale events, and four real Mooseium
media endings in sequence (accelerated by seeking). OS media commands are simulated through
registered handlers. Desktop headless Chrome does not model a locked Android/iPhone.

All 196 audio files are included and byte-identical to the released source manifest;
180 files also match approval SHA-256 pins. catalog.json, media-assets.json, player.mjs,
library-backup.mjs, song IDs, album order, download restrictions, localStorage key, and
collection formats are unchanged. There is no state reset, new audio cache, account,
subscription, paid dependency, service, or recurring job.

Additional browser/fault results and the immutable preview identity are recorded with the
candidate's review handoff. A passing automated run is not independent human review.

## Required release gate

1. Keep production deployment `d717a3aa-d206-491b-ab19-fd7c309b0f22` (196 songs) untouched.
   For this code-only fix, the rollback target must also retain all 196 songs.
2. Independently review the focused diff and frozen payload/manifest identity; verify preview
   catalog, all media, missing-file behavior, saved collections, and byte-range behavior.
   Pages preview hosts may return full 200 responses to Range; never call those verified seeks.
3. On the affected phone, open the preview in the same browser engine, enable local playback
   diagnostics in Library, start Mooseium from Poofs For Blazin, then lock the screen and
   leave the phone unplugged/idle for at least five complete consecutive tracks. Do not seek
   through this acceptance run. Repeat shuffle and lock-screen Pause/Resume/Next; verify Pause
   remains paused. Export the local log if it stops. Record phone, OS/browser, battery policy,
   output route, duration, and result. Preview has separate storage; it does not modify the
   production collection or prove that the installed production PWA loaded the new code.
4. Require independent verification and device acceptance before a separate production
   release decision. After publication, confirm station-6 in the installed PWA after reopening
   online and repeat the locked-phone test without clearing data or reinstalling.

Do not mark the reported physical-phone issue resolved until that gate passes. Native Android
uses a separate playback implementation and is outside this PWA patch.
