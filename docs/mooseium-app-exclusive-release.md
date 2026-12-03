# Mooseium — first Listening Room exclusive: release procedure

**Status: staged, not published.** The intended branch is `fix/listen-mooseium-exclusive`, stacked on `fix/listen-release-entry-guards` ([PR #18](https://github.com/weave0/heavymoose/pull/18)). Use the guarded uploader from that base. The album PR number is not assigned in this document.

The staged manifest deliberately leaves the checked-in playable catalog at **178 songs**. Running the importer locally with `--apply` adds the 18 approved recordings, producing **196 songs, 39 album records and 180 audio checksum pins** for this baseline. Keeping the remote source catalog at 178 until publication prevents CI hydration from requesting unpublished Mooseium audio. A source-only checkout is not a complete release artifact.

## Approved release identity

| Item | Approved value |
| --- | --- |
| Artist / album | Heavy Moose / **Mooseium** |
| Distribution | First Listening Room app-exclusive release; `appExclusive:true`, `exclusiveReleaseNumber:1` |
| Album ID | `mooseium` |
| Track IDs | `heavy-moose-mooseium-1` through `heavy-moose-mooseium-18` |
| Audio destinations | `assets/audio/listen/heavy-moose/mooseium/01.mp3` through `18.mp3` |
| Permissions | All 18 tracks have `downloadAllowed:false`; no offline audio cache or download feature |
| Source | Owner-supplied `R3.zip`, 160,300,991 bytes |
| Source archive SHA-256 | `cbd5f70b8832f33acdaee1bbfebeb0d2440006e38a38df65f2251b4eb645e603` |
| Cover | Original `Violet Antlers Behind Glass.png`, 2,223,115 bytes; copy unchanged to `assets/images/listen/mooseium.png` |
| Cover SHA-256 | `dcee06d96a66ffac3383fc14c692ab15522dbec0192635d29c204eb22853488c` |
| Audio | 18 MP3s, 158,540,848 bytes; exact per-file lengths, hashes and measured durations in `listen/staging/approved-mooseium-release.json` |

The planned metadata date is **2026-12-02**. Before freezing, reconcile it with the actual release date in America/Chicago if publication is delayed. The importer currently validates that date explicitly: a date change must update the reviewed manifest **and** importer validation together, then rerun the staging checks. Do not relabel an already frozen artifact.

### Fixed approved sequence

| # | Title | # | Title |
| --- | --- | --- | --- |
| 1 | Poofs For Blazin | 10 | Imagine |
| 2 | Hrm Trot | 11 | Hrm Trot Dos |
| 3 | Home | 12 | Homenuts |
| 4 | Cloud Fluffs | 13 | Cloudy Fluff |
| 5 | Just Be Chill | 14 | JBC |
| 6 | Peace | 15 | Peace Nownuts |
| 7 | Indeed It Does | 16 | It Is |
| 8 | Catitude | 17 | Noice |
| 9 | Mooseium | 18 | Song Song |

The opening track follows the owner's direction. Related title pairs are separated by nine positions. This is the saved album sequence, not a shuffle performed during import or publication.

## 1. Reconcile the source and the current rollback artifact

Work in an isolated checkout of the current album branch on the existing authorized Windows uploader, WeaverASUS, with Node.js, PowerShell 5.1+, Chrome, `playwright-core` and the existing Wrangler sign-in. Preserve newer work. The uploader targets **`heavymoose-listen` only**, with production branch `main`. **`npm run deploy` targets the main artist website and must not be used.** Do not introduce a different host, paid service or source-only deployment to work around missing local media or uploader access.

Record the exact Git head and reviewed diff. Confirm the release-entry guard tests pass; the uploader accepts only one operation mode and rejects production branch names in preview mode. Confirm catalog-dependent tests support 196 songs: historical 128-song fixtures must stay historical, while rebuilt queues must match the current catalog rather than a hard-coded 178.

The last recorded production baseline is deployment `c7b49dfe-dc1b-4f24-9912-ec83a601f48f`, release `46f4658bd1063c9ab5a73f7847def5bbc18d51d243b3b0b60ef013e4ce65ab1a`. Its frozen artifact was `C:\Users\brett\hm-release\artifacts\candidate-station4-8c3d515`. These are lookup references, not proof that production has remained unchanged.

Select and verify a frozen artifact matching the release **currently serving** before publication. The older `rollback-e2497470-83d0216a` in historical instructions is the predecessor of station-4; do not automatically use it as the Mooseium rollback. The uploader rehashes a supplied rollback directory but does not establish that it matches current production, so the independent baseline check is required.

From the repository root, set the actual local locations. The R3 example below is a proposed extraction location, not a claim that it exists:

```powershell
$hmMooseiumSource = 'C:\Users\brett\hm-release\sources\R3'
$hmApprovedSource = 'C:\Heavy Moose\Approved Album Tracks'
$hmCandidate = 'C:\Users\brett\hm-release\artifacts\candidate-mooseium-' + (Get-Date -Format yyyyMMdd-HHmmss)
$hmPreviewBranch = 'fix-listen-mooseium-exclusive'
$hmRollback = 'C:\Users\brett\hm-release\artifacts\candidate-station4-8c3d515'
```

Use `$hmRollback` above only if it still matches production. Verify its payload and live bytes, with evidence outside the frozen directory:

```powershell
node scripts/listen-artifact.cjs hash $hmRollback
$hmRollbackId = Get-Content -Raw (Join-Path $hmRollback 'artifact.json') | ConvertFrom-Json
$hmBaselineEvidence = $hmRollback + '-mooseium-preflight'
New-Item -ItemType Directory -Force $hmBaselineEvidence | Out-Null
node scripts/verify-listen-deployment.cjs --base https://listen.heavymoose.com --expect-tracks $hmRollbackId.tracks --manifest (Join-Path $hmRollback 'listen-release-manifest.json') --dir (Join-Path $hmRollback 'listen') --wait-for-release 600 --out (Join-Path $hmBaselineEvidence 'live-baseline.json')
```

Stop on any nonzero exit or mismatched identity. Do not proceed merely because the artifact directory exists.

## 2. Audit and stage the approved album locally

Extract the approved archive without changing names or recording bytes. The importer's `--source` is the extracted directory containing the 18 named MP3s and PNG:

```powershell
node scripts/prepare-mooseium.cjs --source $hmMooseiumSource
node scripts/prepare-mooseium.cjs --source $hmMooseiumSource --apply
```

Stop if the audit fails; run `--apply` only after it passes. The audit writes nothing. Apply verifies every approved source and existing destination, refuses conflicts, copies the original bytes and adds catalog metadata/pins. Repeating the identical import is a no-op. Verify the resulting counts and the preservation of all original track IDs, URLs, permissions and album objects. All 19 copied assets must match the manifest. Keep MP3s, ZIPs and private source directories out of Git.

Review and capture the resulting source, catalog metadata, media pins and **approved cover PNG** in an exact local commit before freezing; keep unpublished catalog metadata local until the audio is serving. The cover belongs with the source assets because `hydrate-listen.cjs` restores audio only. Keep every MP3 and the source ZIP out of that commit. The original source archive and recordings remain unchanged. The uploader's `-Source` below refers to the **existing approved source folder for the earlier 103 recordings**, not to the new R3 directory.

## 3. Build and freeze one complete 196-song candidate

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Prepare -Source $hmApprovedSource -ExpectTracks 196 -ArtifactDir $hmCandidate
```

This stages the earlier approved recordings, runs `hydrate-listen.cjs`, executes unit/source checks, builds the isolated `dist/listen`, verifies `--require-approved --expect-tracks 196`, and freezes one new directory. All 178 existing recordings and 18 Mooseium recordings must be physically present; a catalog JSON file listing 196 is insufficient. Stop if any earlier media is missing or any gate fails.

Reconcile the frozen artifact's `commit`, `trackedChangesAtFreeze`, payload tree hash and manifest release ID with the exact reviewed source, generated catalog and full file inventory. Independently verify manifest hashes against payload bytes; the existing artifact hash command alone does not validate every manifest entry. If tracked source changes remain, commit the reviewed source/metadata and prepare a **new** candidate directory. Preserve the old frozen artifact instead of editing or relabeling it. Cloudflare's `commit_dirty:true` is forced by this uploader and is not proof of the actual source state.

## 4. Validate that exact candidate independently on preview

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Preview -Source $hmApprovedSource -ExpectTracks 196 -ArtifactDir $hmCandidate -PreviewBranch $hmPreviewBranch
```

This uploads the frozen artifact to a non-production branch, verifies published files and all 196 full MP3 hashes, runs preview browser checks, and tests a rehashed copy locally with real range support and simulated faults. Evidence is written to `$hmCandidate-evidence`, ending in `preview-gate.json`.

An independent reviewer/agent must validate the same tree hash, release manifest and source commit. Check the album title, cover, sequence, first-exclusive label, mobile layout, full 196-song shuffle, update from an existing 178-song session, current-playback preservation, and saved collections. Report actual test counts, failures, retries and limitations. Do not replace this check with a green syntax/CI badge.

The previously observed pages.dev full-body HTTP 200 behavior remains a **range limitation**. It can establish full-file SHA-256 agreement, but cannot establish HTTP 206 seeking. The local served-copy checks need genuine ranges. Production must later pass **588 real range probes: start, middle and end for each of 196 songs**. No production range waiver is permitted.

## 5. Publish only after the independent candidate gate passes

Reconfirm the current production/rollback pairing immediately before upload. Publish the identical frozen directory through the existing uploader:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Publish -Source $hmApprovedSource -ExpectTracks 196 -ArtifactDir $hmCandidate -RollbackDir $hmRollback
```

The uploader requires matching preview evidence, waits for the intended catalog/media manifest to propagate, then verifies live files, **196/196 MP3 hashes**, audio content types/lengths, **588/588 correct HTTP 206 byte-range responses**, and the non-cacheable missing-audio 404. A failed production verification triggers redeployment and verification of the selected rollback artifact. Verify any uncertain upload outcome before claiming success or retrying.

Manual rollback uses the same verified artifact:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Rollback -RollbackDir $hmRollback
```

After successful live verification, push the exact reviewed source/metadata commit to the album branch, including the generated catalog, media pins and approved cover PNG, so CI can hydrate the newly published recordings. Do not merge PR #13, #17 or #18 as a deployment shortcut. Record production/preview deployment IDs, exact source commit, release ID, payload hash, final count, test evidence and rollback identity in the release record. Do not mark Mooseium published until those checks are complete.

Physical phone/vehicle acceptance remains covered by [Listening Room Android QA](listening-room-android-qa.md) and the [native Android acceptance checklist on PR #17's branch](https://github.com/weave0/heavymoose/blob/feat/android-native/docs/android-acceptance-checklist.md). This album preparation does not certify Android Auto, locked-phone endurance or the unresolved vehicle media-routing incident.
