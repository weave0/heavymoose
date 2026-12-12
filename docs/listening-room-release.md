# Heavy Moose Listening Room — zero-cost launch playbook
**Updated November 30, 2026, 6:45 PM CT. LIVE: release `83d0216a83df7d3b…` (178 songs; app shell station-3 / service worker v7) is production deployment `e2497470-69a7-4956-b98a-93a568af45b1` on heavymoose-listen. Rollback target: `5eb9fdd7-0a62-49e3-a65d-e4e5c6ceeb61` (same 178 songs, previous app). Batch 3 details: docs/listening-room-batch3.md.**

The website already has a separate Cloudflare Pages project called \`heavymoose-listen\` and its verified custom domain \`https://listen.heavymoose.com\`. The main \`heavymoose\` Pages project and \`heavymoose.com\` homepage must never be modified by this release.

## What is actually ready

- Installable, standalone, dark mobile PWA with real 192/512px app icons, a visible **Get the app** control, and Android/iOS installation instructions.
- One HTML5 audio player, enlarged full-screen mobile controls, media session artwork/transport, queue, favorites, recent, playlists, Shuffle Everything, repeat modes and nonstop Play All. Likes/playlists persist in the device's browser without a login. Export/import collection backup supports transferring saved selections to a new device.
- The existing manifest includes 38 catalog releases and 25 playable recordings. The user supplied two approved archives (1.zip and 2.zip): **103 additional MP3s across seven existing albums**, 898,125,610 source bytes (856.5 MiB), no exact SHA duplicates, all audio files decoded without errors in the original audit.
- Six approved releases have 88 titles matched to published track lists. **Word** titles now come from the published Apple Music track list (album 6779770887) by approved position: 9 positions are confirmed by distinctive durations (source within 0.05 s of published); positions 1, 5, 6, 10, 11 and 15 are all 7:59 recordings, so their titles rest on position only and keep the "working title" flag. The two **Argh** source files numbered 1 and 12 keep their approved source positions and review flag: their durations match each other's published positions (source 01 = 115.80 s ≈ published #12 "Cards (Indeed)" 115.96 s; source 12 = 111.07 s ≈ published #1 "Cards" 111.24 s), which needs an owner decision rather than a silent swap. All new recordings are listening-only with download/offline permission false.
- All 103 expected MP3 byte lengths and SHA-256 hashes are pinned in \`listen/staging/approved-albums-assets.json\`. The repo does NOT store MP3s. All required new files are smaller than Pages' 25 MiB per-asset limit.
- A local copy/ingestion test against the actual 103 recordings succeeded with 103 catalog entries and no source file modifications. Automated GitHub CI independently tests the importer using a synthetic source fixture.

## Four-stage procedure on the Windows PC holding the approved albums

The local source defaults to \`C:\Heavy Moose\Approved Album Tracks\`. Original files remain untouched. Download/checkout the existing \`feat/listening-room\` branch of \`weave0/heavymoose\`. Node.js and PowerShell 5.1+ are needed. The only deployment tooling is the free Cloudflare Wrangler CLI.

**1. Read-only SHA validation** (no copied music, no changes to catalog):

    powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1

If any source file has different bytes from the approved uploaded archive, STOP. The script cannot select a substitute or silently change an album.

**2. Build and verify without deploying:**

    powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Prepare

This performs the exact-hash check again, copies only missing MP3s into Git-ignored \`assets/audio/listen/\`, updates the local catalog and the media pin list, rehydrates all previous listening-only tracks, runs tests, and builds \`dist/listen\`. It then verifies **every** currently playable track and its cover art, 112 pinned media objects, all PWA icons, and the service worker's explicit no-cache audio policy. If any step fails, nothing is published. Before changing the catalog, timestamped backups are written under \`dist/approved-import-backups/\`.

Optional preview:

    node scripts/preview-listen.cjs

Open \`http://127.0.0.1:3001\` to play songs on your PC. For phone testing on the same Wi-Fi, use a secure tunnel or a temporary HTTPS preview; do not assume an HTTP LAN host qualifies as installable PWA on another phone.

**3. Isolated HTTPS preview (never production), after `npx wrangler@4 login`:**

    powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Preview

Re-runs the whole preflight, deploys `dist/listen` to the `release-preview` branch of **heavymoose-listen** (`https://release-preview.heavymoose-listen.pages.dev`), then runs `scripts/verify-listen-deployment.cjs`: every published file must return 200 with the exact Content-Length, Content-Type and SHA-256 from `dist/listen-release-manifest.json`, and every MP3 must answer three byte-range probes (start, random middle, last 1 KiB) with 206, a correct Content-Range and identical bytes. Evidence: `dist/release-evidence/preview-verification.json`. Then run the browser gates against the preview:

    npm i --no-save playwright-core
    node scripts/e2e-listen.mjs --base https://release-preview.heavymoose-listen.pages.dev/ --expect-tracks 128 --chrome "C:\Program Files\Google\Chrome\Application\chrome.exe" --out dist/release-evidence/preview-e2e.json --shots dist/release-evidence/shots

Gates: every MP3 decodes in Chrome, Shuffle everything plays, seek (HTTP 206), continuous play across a track end, next/previous, favorites survive reload, playlist create/add, collection export then import on a fresh profile, 412x915 touch layout without sideways scrolling, and Chrome's own PWA installability check (manifest, 192/512 icons, service worker control, no cached MP3s).

**4. Production, only when the identical build passed step 3:**

    powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Publish

Refuses unless `preview-verification.json` has the same release id, zero problems and 128/128 MP3s. Records the current production deployment (`wrangler pages deployment list --project-name=heavymoose-listen --environment=production --json` → `dist/release-evidence/rollback-target.json`), deploys to branch `main` of **heavymoose-listen** only, then re-runs the per-file verifier on `https://listen.heavymoose.com` (`production-verification.json`).

**Rollback:** Cloudflare dashboard → Workers & Pages → heavymoose-listen → Deployments → the recorded rollback deployment → ⋯ → *Rollback to this deployment* (free, instant). Equivalent API: `POST /accounts/{account_id}/pages/projects/heavymoose-listen/deployments/{deployment_id}/rollback`. Never touch the `heavymoose` project.

**5. Physical Android check:** follow [listening-room-android-qa.md](listening-room-android-qa.md) on the preview and again on production.

## Release run status (November 30, 2026)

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

## GitHub, production sync and future recovery

The GitHub Listening Room workflow has deliberately been changed to **validation only**. A GitHub checkout cannot reconstruct the user's private 856.5 MiB approved audio until those files are already published. Automatic deployment from CI would otherwise risk replacing the live app with a source-only build. The authenticated local Wrangler publishing workflow is the only release mechanism.

After successful publication, commit the resulting updated \`listen/catalog.json\` and \`listen/media-assets.json\` (metadata only) to the listening-room PR. At that point GitHub CI can retrieve the extra MP3s from the live deployment by their hashes for future validation. Do not commit \`assets/audio/listen/\`, \`dist/\`, the original master folder, or ZIPs.

## Cost and operational reality

No account, subscription, app-store registration or ongoing paid service is introduced. Cloudflare Pages Free currently permits up to 20,000 files per project with a **25 MiB maximum individual asset**. The approved recordings fit these per-file constraints; they total around 857 MiB plus the existing catalog's audio. Confirm the account is on a free Pages plan before uploading, and monitor actual Cloudflare usage. Audio streaming itself cannot prevent listeners from making recordings or downloading media through browser developer tools; the app intentionally does not present download buttons.

### Out of scope without separate authorization
Native Google Play listing, native Android Auto album browsing, paid object storage, account-based cloud sync, true offline caching of restricted audio, and automatically changing disputed Argh 1/12 track identities or claiming the 15 Word working titles are verified.
