# Heavy Moose Listening Room — release runbook

This file has two parts. **Current instructions** say how to release today and are kept up to date.
**Historical records** below are frozen logs of past releases; their counts, IDs and commands describe
those runs only and must not be copied into a new release.

The Listening Room is the separate Cloudflare Pages project `heavymoose-listen` (custom domain
`https://listen.heavymoose.com`, production branch `main`). The main `heavymoose` Pages project and the
heavymoose.com homepage are never touched by this tooling. `npm run deploy` targets the MAIN site and must
not be used for the Listening Room.

## Current production (published December 2, 2026, 4:40 PM CT)

<!-- CURRENT-BASELINE -->
| | |
|---|---|
| Production deployment | `c7b49dfe-dc1b-4f24-9912-ec83a601f48f` (heavymoose-listen, branch `main`) |
| Release id (manifest) | `46f4658bd1063c9ab5a73f7847def5bbc18d51d243b3b0b60ef013e4ce65ab1a` |
| Frozen artifact | `C:\Users\brett\hm-release\artifacts\candidate-station4-8c3d515` — 233 files (178 MP3), tree `28685956ae6d4975f44c09b93c05b9d0ec54ae8589df7a93d058e065e3c2ff03` |
| Source | app commit `8c3d515` on `fix/listen-playback-intent` (deployed from worktree head `33595d7`; later commits there touch only tooling/docs) |
| Recordings | 178 MP3s, catalog fingerprint `178-80bpze`, 162 SHA-256 pins in `listen/media-assets.json` |
| App / service worker | `station-4` / `gfv-room-shell-v8` |
| Live check | 232/232 files, 178/178 MP3 SHA-256 + type + length, 534/534 range probes 206 (no waiver), missing audio 404 + `no-store`; re-verified independently (exit 0) |
| Rollback | `-Rollback -RollbackDir C:\Users\brett\hm-release\artifacts\rollback-e2497470-83d0216a` (tree `7887c5c4538d3c00b586460a0b0a9abf86900232d1dfe03ff410c3b0208332ff`, previous production `e2497470` / release `83d0216a`) |

Where the recordings come from: 103 artist-approved MP3s in `C:\Heavy Moose\Approved Album Tracks`
(pinned in `listen/staging/approved-albums-assets.json`), Batch 3 (Fwomp 11, Nutha 15, Pas de l'art 24)
staged under the Git-ignored `assets/audio/listen/heavy-moose/b3r2/` from the approved Batch 3 sources
(evidence: `docs/listening-room-batch3.md`, b3-keep/b3r2 import logs), and the earlier pinned recordings
hydrated by `scripts/hydrate-listen.cjs` from their pinned hashes. Audio is never in Git.

## Current instructions

Requirements: Windows PC with the approved sources, Node.js, PowerShell 5.1+, `npx wrangler@4.169.1`
signed in (`npx wrangler@4.169.1 login`), Chrome, and `npm i --no-save playwright-core`.
Every command runs from the repository root of the release worktree. `-ExpectTracks` has no default.

**0. Read-only audit** (no copies, no uploads):

    powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1

**1. Build and freeze ONE candidate** (stages audio without touching originals, runs unit tests, builds
`dist/listen` with the Git-ignored audio, verifies every file and checksum, then copies it into a NEW
directory and records `artifact.json`: release id, file count, tree hash, commit):

    powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Prepare -ExpectTracks 178 -ArtifactDir C:\Users\brett\hm-release\artifacts\candidate-<name>

From here on the directory is frozen. `node scripts/listen-artifact.cjs hash <dir>` re-checks it; every
later step does so automatically and refuses if anything changed.

**2. Preview the frozen candidate** (Pages preview branch, never production):

    powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Preview -ExpectTracks 178 -ArtifactDir <dir> -PreviewBranch <branch>

Checks, all against the one frozen directory:
- On the preview host: every file 200 with exact length, type and SHA-256 (`verify-listen-deployment.cjs`
  with the artifact's `--manifest/--dir`), missing audio is a 404 with `no-store` (not the app shell), the
  browser suite (`e2e-listen.mjs --range-limited`: decode all 178, controls, persistence, mobile layout,
  stale-queue migration, PWA) and the playback tests that need neither seeking nor faults (T8, T9, T10, T12).
- On a COPY of the same directory served locally with real 206 ranges (`listen-test-server.mjs`, re-hashed
  before and after): the full browser suite, and the playback regression suite with SIMULATED network faults
  (T1–T13; a failed test is retried once and a pass after a retry is reported as FLAKY with the first error).

Evidence goes to `<dir>-evidence\` (outside the frozen directory), ending with `preview-gate.json`.

**Range limitation:** `*.pages.dev` answers Range requests with 200 and the full body. The verifier then
SHA-checks the full body and prints `RANGE LIMITATION` (`rangeVerified: false`), and the three seek-dependent
browser gates (seek, continuous advance at a track end, screen-off advance) are recorded as `LIMITATION`,
not as passes. They are proven on the 206 served copy, and byte ranges on the real host only by the
production check, which allows no waiver. (Measured December 2, 2026: the old production code fails the same
three gates on pages.dev and passes them where ranges work, so this is the host, not the app.)

**3. Production, only after the owner independently validated the same candidate:**

    powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Publish -ExpectTracks 178 -ArtifactDir <dir> -RollbackDir C:\Users\brett\hm-release\artifacts\rollback-e2497470-83d0216a

Refuses unless `preview-gate.json` matches the artifact's tree hash and release id with zero problems.
Records the current production deployment, deploys `<dir>\listen` to branch `main` of heavymoose-listen,
then verifies production with no waiver (206 required on every probe). If that check fails it immediately
redeploys the rollback directory and verifies it.

**Rollback** (Wrangler has no Pages rollback command; the rollback is a redeploy of the frozen previous
release, which is byte-identical and therefore restores the same release id):

    powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Rollback -RollbackDir C:\Users\brett\hm-release\artifacts\rollback-e2497470-83d0216a

The Cloudflare dashboard (heavymoose-listen → Deployments → ⋯ → Rollback) is an alternative if it is available.

**4. Physical checks:** [listening-room-android-qa.md](listening-room-android-qa.md).

## Playback reliability model (station-4)

- One explicit playback intent (`playing` / `paused` / `stopped`) set only by listener commands (buttons,
  Media Session play/pause/stop/next/previous/seek, natural ending). Every new command bumps a token;
  pending retries and `play()` completions carrying an older token are ignored.
- A pause the app did not request (another app took audio, a call, the OS) is treated as a pause: the app
  does not resume by itself.
- Network/decoder errors while the listener wants playback: up to 4 retries (1 s, 2.5 s, 5 s, 10 s, and
  immediately when the browser reports online), each reloading the SAME recording at the remembered
  position (a seek during recovery updates it). Pause/Stop/track change cancels them. When they run out
  the listener is told and Play resumes at the same position. Nothing is skipped silently.
- Prewarm measurement (December 1, 2026, Chrome 156 against production, n=5 per variant, CDP throttling
  none / 4 Mbps 150 ms / 1 Mbps 300 ms): the shipped cancelled `Range: bytes=0-524287` fetch received
  **0 body bytes** in all 15 runs; medians cold vs prewarm 113/11 ms (fast), 291/291 ms (mid),
  848/12,119 ms (slow). A bounded 256 KiB read did populate the cache but helped only where start was
  already under 300 ms and was mixed on the slow profile (median 9,233 ms). Decision: **removed**, no
  replacement prefetch (no demonstrated benefit on slow links; extra cellular data). Evidence:
  `C:\Users\brett\hm-release\baseline-t16\prewarm-*.json`. Desktop emulation, not an Android phone on cellular.
- Optional local diagnostics (Library page → Playback diagnostics): off by default, last 400 events,
  debounced local storage, export/clear; no URLs, names or remote sending; command sources are not guessed.

## GitHub and recovery

The GitHub Listening Room workflow has deliberately been changed to **validation only**. A GitHub checkout cannot reconstruct the user's private 856.5 MiB approved audio until those files are already published. Automatic deployment from CI would otherwise risk replacing the live app with a source-only build. The authenticated local Wrangler publishing workflow is the only release mechanism.

After successful publication, commit the resulting updated \`listen/catalog.json\` and \`listen/media-assets.json\` (metadata only) to the listening-room PR. At that point GitHub CI can retrieve the extra MP3s from the live deployment by their hashes for future validation. Do not commit \`assets/audio/listen/\`, \`dist/\`, the original master folder, or ZIPs.

## Cost and operational reality

No account, subscription, app-store registration or ongoing paid service is introduced. Cloudflare Pages Free currently permits up to 20,000 files per project with a **25 MiB maximum individual asset**. The approved recordings fit these per-file constraints; they total around 857 MiB plus the existing catalog's audio. Confirm the account is on a free Pages plan before uploading, and monitor actual Cloudflare usage. Audio streaming itself cannot prevent listeners from making recordings or downloading media through browser developer tools; the app intentionally does not present download buttons.

### Out of scope without separate authorization
Native Google Play listing, native Android Auto album browsing, paid object storage, account-based cloud sync, true offline caching of restricted audio, and automatically changing disputed Argh 1/12 track identities or claiming the 15 Word working titles are verified.

---

## Historical records (frozen; do not reuse these numbers or commands)

### Original 128-song release notes (November 30, 2026)
- Installable, standalone, dark mobile PWA with real 192/512px app icons, a visible **Get the app** control, and Android/iOS installation instructions.
- One HTML5 audio player, enlarged full-screen mobile controls, media session artwork/transport, queue, favorites, recent, playlists, Shuffle Everything, repeat modes and nonstop Play All. Likes/playlists persist in the device's browser without a login. Export/import collection backup supports transferring saved selections to a new device.
- The existing manifest includes 38 catalog releases and 25 playable recordings. The user supplied two approved archives (1.zip and 2.zip): **103 additional MP3s across seven existing albums**, 898,125,610 source bytes (856.5 MiB), no exact SHA duplicates, all audio files decoded without errors in the original audit.
- Six approved releases have 88 titles matched to published track lists. **Word** titles now come from the published Apple Music track list (album 6779770887) by approved position: 9 positions are confirmed by distinctive durations (source within 0.05 s of published); positions 1, 5, 6, 10, 11 and 15 are all 7:59 recordings, so their titles rest on position only and keep the "working title" flag. The two **Argh** source files numbered 1 and 12 keep their approved source positions and review flag: their durations match each other's published positions (source 01 = 115.80 s ≈ published #12 "Cards (Indeed)" 115.96 s; source 12 = 111.07 s ≈ published #1 "Cards" 111.24 s), which needs an owner decision rather than a silent swap. All new recordings are listening-only with download/offline permission false.
- All 103 expected MP3 byte lengths and SHA-256 hashes are pinned in \`listen/staging/approved-albums-assets.json\`. The repo does NOT store MP3s. All required new files are smaller than Pages' 25 MiB per-asset limit.
- A local copy/ingestion test against the actual 103 recordings succeeded with 103 catalog entries and no source file modifications. Automated GitHub CI independently tests the importer using a synthetic source fixture.

The original procedure used `-Prepare`/`-Preview`/`-Publish` without a frozen artifact and dashboard
rollback; it was replaced on December 1, 2026 by the frozen-artifact flow above.

### Release run log
- Source: 103/103 approved MP3s match their pinned SHA-256; originals re-hashed after every run, 0 changes.
- Metadata: Word titles owner-confirmed by track number (Amazon Music list); Argh 1/12 titles swapped to match audio by owner decision. 0 tracks flagged.
- Preview `5f68a4d1-56b4-46ae-8ea8-ab6b7218e757` (https://release-preview.heavymoose-listen.pages.dev): 180/180 files and 128/128 MP3s SHA-256 verified. `*.pages.dev` never honours Range (always 200 + full body), so seek could not be proven there; owner approved a narrow waiver (`--waive-pages-dev-range-200`, pages.dev hosts only, full SHA-verified body required), recorded in the evidence.
- Production `14bb448b-3885-45de-acec-d6fb7036394f` (branch `main`): `verify-listen-deployment.cjs` on https://listen.heavymoose.com — 180/180 files, 128/128 MP3s (200, length, type, SHA-256) and 384/384 range probes returning 206; confirmed again from a second network. Browser gates on production: 12/12 (128 decoded, seek via 206, continuous, shuffle, favorites, playlists, backup, mobile, PWA installability).
- Rollback: dashboard → heavymoose-listen → Deployments → `96dbe38a-cc48-4611-a382-be01362140e8` → Rollback to this deployment.
- Remaining: physical Android checklist in [listening-room-android-qa.md](listening-room-android-qa.md).

- Batch 3 production `5eb9fdd7-0a62-49e3-a65d-e4e5c6ceeb61` (November 30, 2026, 6:12 PM CT): 231/231 files, 178/178 MP3s SHA-256 verified, 534/534 range probes 206 with no waiver, missing-audio probe 404 + no-store, browser suite 12/12 on https://listen.heavymoose.com. Batch 3 audio lives under `assets/audio/listen/heavy-moose/b3r2/`.

- Phone fixes, production `e2497470-69a7-4956-b98a-93a568af45b1` (November 30, 2026, 6:42 PM CT): 231/231 files, 178/178 MP3s SHA-256, 534/534 range probes 206 (no waiver), browser suite 15/15 including screen-off advance, stale cached catalog pickup and in-place release adoption.
  - Shuffle: saved and long-running queues now carry the catalog release id (track count + hash of IDs) and a queue source. When the release changes, a whole-library queue (Shuffle All / Play everything, or a legacy saved queue with repeat all or 3+ releases) is rebuilt from the full library; album, artist and playlist queues are kept. An open installed app re-checks catalog.json when it returns to the foreground (60 s throttle) and adopts a new release without stopping playback.
  - Locked screen: play() is requested inside the ended handler before any storage/DOM work, the pause that precedes ended no longer marks the Media Session paused, the next song is chosen ~25 s early and its first 512 KB warmed, one automatic retry on a network error, and the Media Session reports paused only when playback really stops.
  - Service worker v7 with updateViaCache none and an update check on foreground; catalog.json stays network-first.

- Station-4 (playback intent, bounded same-recording recovery, prewarm removed, local diagnostics),
  production `c7b49dfe-dc1b-4f24-9912-ec83a601f48f` (December 2, 2026, 4:40 PM CT), release `46f4658b…`, replacing
  `e2497470` / `83d0216a`. Preview `ca18d851` gate: files 232/232, 178/178 SHA, 3 range-dependent gates
  LIMITATION on pages.dev, 15/15 browser and 14/14 simulated-fault tests on a 206 copy of the same artifact.
