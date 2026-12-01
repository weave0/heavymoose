# Heavy Moose Listening Room — approved batch 3

## Immutable source audit

3.zip contained 50 MP3s, 370,429,910 bytes, three existing catalog albums. Every file decoded successfully with FFmpeg. There were 49 distinct SHA-256 hashes: Pas de l'art tracks 04 and 05 were byte-identical. No exact match to the 112 previously pinned live MP3s. The remaining 16 legacy live tracks must also be compared by the existing release verifier.

The owner has clarified that track 05 was the mistaken file and should be replaced, leaving track 04 untouched. The replacement upload 05(1).mp3 is now independently verified: 6,434,712 bytes, 160.026122 seconds, 320 kbps MP3, stereo 44.1 kHz, full decode passed, SHA-256 064381b59eb15f78efa0d3824c6be62035c0b6465cdc185cdf939ebdc2d71e51. See listen/staging/approved-batch3-track05-correction.json. The effective corrected batch has 50 distinct SHA-256 hashes; no overlap with the 112 existing pins. Preserve the original audit; never silently overwrite original source files.

| Album | Tracks | Current release plan |
| --- | ---: | --- |
| Fwomp | 11 | Published titles and durations verified against Amazon Music. All duration differences below 0.5 seconds. Ready for local verification. |
| Nutha | 15 | Resolved: Apple Music 6820322879 titles, all 15 duration-verified (+0.024 to +0.04 s; tracks 11 and 15 are 48 kHz at -0.16 s). |
| Pas de l'art | 24 | Resolved: Apple Music 6789486076 (iTunes lookup re-checked 2026-11-30), all 24 within 0.06 s using corrected 05 (SHA 064381b5...). Owner decision t12s2: source 02 (244.43 s) = "Sorry (kinda)" (published #18, 244.40 s); source 18 (208.85 s) = "Sorry ('bout your wall)" (published #2, 208.80 s). Audio keeps its slots, as for Argh. |

Baseline: 128 tracks, 112 pinned recordings; production rollback target 14bb448b-3885-45de-acec-d6fb7036394f (reconfirm immediately before publishing). Full corrected batch adds 50 tracks for 178 total, 162 pins, subject to all release checks.

## Local execution

Use the existing feat/listening-room branch and PR #13. Do not commit MP3s or archives. The original audit is listen/staging/approved-batch3-audit.json. The separate reviewed release plan is listen/staging/approved-batch3-release.json. Only complete, reviewed albums enter this plan.

1. Locate the approved extracted files and the owner's corrected Pas de l'art/05.mp3 (or 05(1).mp3). Match the correction manifest exactly. Keep the original duplicate archive intact. SHA-256, byte length, FFprobe duration/codec, full FFmpeg decode and duplicate checks must be performed on the corrected MP3. Record replacementApproval with approvedByOwner:true and specific evidence, only for this explicitly authorized replacement.
2. Resolve official numbered titles and durations for Nutha (Apple Music ID 6820322879) and Pas de l'art (6789486076). Query iTunes album lookup with entity=song, or the official distributor/streaming track list. Compare durations and source numbering; if ambiguous, obtain owner confirmation. Never invent titles. Fwomp source: https://music.amazon.ca/albums/B0HKLX47GL. Add only reviewed full albums to the release plan, with READY_FOR_LOCAL_VERIFICATION, verified titleStatus, empty reviewFlags, valid SHA-256/bytes and decodeOk:true.
3. Run read-only importer, then --apply after checks. Example:
   node scripts/prepare-approved-batch3.cjs --source "C:\Heavy Moose\Approved Album Tracks" --albums fwomp
   node scripts/prepare-approved-batch3.cjs --source "C:\Heavy Moose\Approved Album Tracks" --albums fwomp --apply
   For all three resolved albums use --albums fwomp,nutha,pas-de-l-art.
4. Hydrate the existing published recordings, preserve all original IDs, permissions and pins, test, build and verify:
   node scripts/hydrate-listen.cjs
   node --test scripts/test-listen.mjs
   node scripts/build-listen.cjs
   node scripts/verify-listen-release.cjs --require-approved
   The release verifier also rejects exact duplicate audio across all songs and hashes all built files. Check exact track count (139 Fwomp only; 154 Fwomp+Nutha; 178 all three), not merely the old minimum 128.
5. Reuse the established PowerShell preview/publish procedure and pass -ExpectTracks with the exact expected count. Source must contain the original approved batches or those assets must already be hydrated. Preview the identical complete release at HTTPS, run existing browser checks, verify every asset SHA and byte ranges; production must pass all three seek checks per MP3 without a preview waiver. Preserve the current live deployment as rollback. No main heavymoose website changes. No paid service or new account.
6. After live verification, commit only metadata, scripts and evidence summaries to PR #13; no MP3 or ZIP media. Do not merge or deploy incomplete albums. Document any unresolved tracks. Physical Android / Bluetooth QA remains separate.

This preparation does not assert a full local release, deployment, or production verification. Live production stays at 128 until the local bot successfully publishes.

## Status 2026-11-30 (CT): LIVE

- Production: 178 playable songs, release 20b27ee850341cf487f7abdfad71a864c30da479ed8f490315a71b43a2f73916, deployment 5eb9fdd7-0a62-49e3-a65d-e4e5c6ceeb61 (published 6:11 PM CT, verified 6:12 PM CT). Rollback target d3445fa2-5763-42be-a6a3-44d7146ef880 (128-song release byte-identical to 14bb448b; a ready rollback folder was staged before publishing).
- Live evidence (no waiver): 231/231 published files byte-identical; 178/178 MP3s pass 200 + length + type + SHA-256; 534/534 byte-range probes return 206; a never-requested missing audio URL returns 404 with Cache-Control no-store; propagation gate passed on its first poll. Browser suite 12/12 (playback, seeking, shuffle, nonstop listening, transport, favorites, playlists, collection backup/restore, PWA installability, mobile layout, no page errors).
- Preservation: all 128 earlier tracks and 112 pins byte-identical; 50 new tracks (Fwomp 11, Nutha 15, Pas de l'art 24), 162 pins, all new tracks downloadAllowed false. Saved collections and positions are keyed by track ID, which did not change.
- Path: Batch 3 audio is published under assets/audio/listen/heavy-moose/b3r2/<album>/NN.mp3 (pathSegment in approved-batch3-release.json). The first attempt (deployment bed54df0, rolled back via d3445fa2) left the SPA HTML fallback cached at the edge for 17 of the original batch 3 URLs; those URLs are no longer referenced and expire on their own.
- Root-cause fix: the build writes assets/audio/404.html (and no top-level 404.html), so missing files under /assets/audio/ get 404 + no-store from Pages instead of the cacheable SPA shell, while app routes keep the SPA fallback. verify-listen-release requires it; verify-listen-deployment probes a fresh missing audio URL and, with --wait-for-release, polls with unique query strings until catalog.json, media-assets.json and every MP3 match the release before requesting any bare MP3 URL. The publish script keeps its 15 s wait and pins wrangler 4.169.1.
