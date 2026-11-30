# Heavy Moose Listening Room — zero-cost launch playbook
**Updated November 30, 2026. Current state: code is in draft PR #13, NOT deployed.**

The website already has a separate Cloudflare Pages project called \`heavymoose-listen\` and its verified custom domain \`https://listen.heavymoose.com\`. The main \`heavymoose\` Pages project and \`heavymoose.com\` homepage must never be modified by this release.

## What is actually ready

- Installable, standalone, dark mobile PWA with real 192/512px app icons, a visible **Get the app** control, and Android/iOS installation instructions.
- One HTML5 audio player, enlarged full-screen mobile controls, media session artwork/transport, queue, favorites, recent, playlists, Shuffle Everything, repeat modes and nonstop Play All. Likes/playlists persist in the device's browser without a login. Export/import collection backup supports transferring saved selections to a new device.
- The existing manifest includes 38 catalog releases and 25 playable recordings. The user supplied two approved archives (1.zip and 2.zip): **103 additional MP3s across seven existing albums**, 898,125,610 source bytes (856.5 MiB), no exact SHA duplicates, all audio files decoded without errors in the original audit.
- Six approved releases have 88 titles matched to published track lists. The 15 tracks of **Word** use explicitly provisional names derived from filename metadata; the two **Argh** source files numbered 1 and 12 retain their approved source positions and display a review flag instead of silently exchanging audio. All new recordings are listening-only with download/offline permission false.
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

**3. Publish only when the complete bundle is ready and you are signed into Cloudflare:**

    npx wrangler@4 login
    powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Publish

Wrangler uploads ONLY \`dist/listen\` to \`heavymoose-listen\`, on its production branch \`main\`. No \`heavymoose\` homepage deployment, DNS edit, paid API, separate database, app-store registration or source MP3 upload to public GitHub is involved.

**4. Verify the public experience before declaring the release complete:**

- Open \`https://listen.heavymoose.com\` and inspect \`catalog.json\`: it should have **at least 128 playable songs** (the original 25 plus the 103 new ones).
- Test audio byte ranges with \`curl -I\` and \`curl -H "Range: bytes=0-4095" -I\` for randomly chosen tracks from each new album, especially large 7:59 tracks, and verify playback and seeking over cellular.
- On Android Chrome, select **Get the app**, follow the OS prompt or manual-install instructions and launch from the home screen. Confirm standalone title/icon, keyboard-free navigation, shuffle-all, favorites, saved playlists, queue restore, export/import JSON, and background/lock-screen media controls where browser support allows.
- Use a Bluetooth headset or a parked car to validate playback start, pause, track-next, navigation interruption, Bluetooth disconnect/reconnect and recovery. A PWA **does not** provide a native Android Auto music-browser interface.
- Confirm streaming works, playlists survive refresh and app restart, source masters did not change, and no restricted recordings expose download/offline controls.
- If the domain fails, roll back in the **heavymoose-listen** Cloudflare Pages dashboard to the previous verified deployment. Do not touch the main homepage project.

## GitHub, production sync and future recovery

The GitHub Listening Room workflow has deliberately been changed to **validation only**. A GitHub checkout cannot reconstruct the user's private 856.5 MiB approved audio until those files are already published. Automatic deployment from CI would otherwise risk replacing the live app with a source-only build. The authenticated local Wrangler publishing workflow is the only release mechanism.

After successful publication, commit the resulting updated \`listen/catalog.json\` and \`listen/media-assets.json\` (metadata only) to the listening-room PR. At that point GitHub CI can retrieve the extra MP3s from the live deployment by their hashes for future validation. Do not commit \`assets/audio/listen/\`, \`dist/\`, the original master folder, or ZIPs.

## Cost and operational reality

No account, subscription, app-store registration or ongoing paid service is introduced. Cloudflare Pages Free currently permits up to 20,000 files per project with a **25 MiB maximum individual asset**. The approved recordings fit these per-file constraints; they total around 857 MiB plus the existing catalog's audio. Confirm the account is on a free Pages plan before uploading, and monitor actual Cloudflare usage. Audio streaming itself cannot prevent listeners from making recordings or downloading media through browser developer tools; the app intentionally does not present download buttons.

### Out of scope without separate authorization
Native Google Play listing, native Android Auto album browsing, paid object storage, account-based cloud sync, true offline caching of restricted audio, and automatically changing disputed Argh 1/12 track identities or claiming the 15 Word working titles are verified.
