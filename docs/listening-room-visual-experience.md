# After Dark / Visualize + Watch
Draft on #21. No production changes, no dependencies. Music catalog, pins, storage and track IDs unchanged. Real official channel snapshot from main media-library.json blob 04fe0166f2d6cf107c3eeb5387a6ce3d4407b8b0 (2026-12-02T15:07:26.302Z): 129 public processed channel entries. Thumbnail/title come from source; title matches are explicitly labeled and not audio-identity claims. Do not infer embed permissions from public status; enable only after API verifies ownership, processed/public, embeddable, and madeForKids=false. Direct YouTube links remain available. No automatic iframe on browsing or script autoplay, no overlays, standard YouTube controls and referrer. On load, pause the audio, cancel its recovery, relinquish parent Media Session actions; destroy iframe on navigation, hidden/pagehide, or explicit audio play; restore handlers without auto-resuming. Verify physical phone and media focus. Legacy Bat Attack now enters the same Watch route.
Visualize: read-only audio clock, 30fps bounded Canvas, three modes, fullscreen when supported, no AudioContext, no extra audio fetch, no offscreen animation, reduced motion honored. Ambient motion is labeled honestly. Optional precomputed three-band RMS samples (250ms) analyzed from exact local audio with FFmpeg. Generate all after isolated build and before freeze with node scripts/build-listen-visual-data.cjs --all; sidecars do not contain audio. CI pilot only uses one pinned recording and logs compact metadata. Rebuild on source changes; retain approval pin match. No live visual-data requests outside Visualize. No video in car UI. Original approved angular HM emblem used as compact header artwork; full icon kit and hero wordmark still require separate asset integration.
For metadata maintenance: refresh main artist site via existing sync, derive Watch snapshot from verified official uploads, preserve explicit editorial connections, verify statuses via scripts/check-listen-video-status.cjs (existing credential), mark unavailable on missing/private and unknown as external-only. Review new entries, verify current YouTube terms and re-check status on refresh. Never place an API key in frontend. Existing approved video status snapshot is not proof of embedding; actual embed/phone tests remain required. 
Safety gates: CI, exact full asset map, browser navigation/queue/iframe/hidden/visualizer tests, 196 audio assets, 180 pins, separate preview, independent visual and physical-phone acceptance. No production deploy or merge.

## Verified status and pilot follow-up
YouTube status receipt 2026-12-03T05:41:57.471Z: all 129 verified processed/public, embeddable, not made for kids. Snapshot expires at 29 days; stale video data is hidden in Watch and search and users are directed to the official channel until metadata is refreshed. Run status checker with --apply to update verified statuses without frontend credentials. Actual playback may still fail because of regional, age, account or browser restrictions. Preserve the direct link and standard YouTube player. FFmpeg is installed only on the CI pilot runner, not on clients or production infrastructure.

## Full catalog analysis / release gate
The exact-head push CI run 47044782811 passed all three jobs; visual-metadata-pilot decoded the SHA-256-pinned Mooseium track 1 (065ef7ab2b3de221d359ad00d27671328346f354bbbc35584c0727cf8fb3a378). The new CI full-catalog analysis and local Prepare workflow generate sidecars before manifest verification/freeze. The verifier independently compares every index and sidecar recording SHA-256 with the actual packaged audio, checks schema and canonical three-band frame encoding, rejects orphaned files, and requires full coverage for Prepare. The CI artifact contains metadata only and expires after three days; no media is uploaded or deployed. This verifies time-indexed intensity data, not beat detection or actual perceptual synchronization. Verify rendered motion against playback, seek, and track transitions on an isolated candidate. No production changes.

## After Dark UX polish
Full catalog CI run 47045079917 passed all three jobs and generated a 574,125-byte metadata-only artifact (15690257946). It validates checksum coverage, not physical listening or perceived synchronization. The subsequent UX pass improves title search scoped to Watch collections, restores search via browser Back, prioritizes known album connections for related videos, adds date/duration metadata and empty states, and keeps explicit music transport in Visualize fullscreen using the existing player commands. Hidden pages no longer draw canvas frames. Uses existing compact approved emblem; no unapproved imagery, audio or dependencies. App station-9 / nightclub-4 / shell v14. External actual video playback and physical devices still require acceptance.

## Living Artwork and Worlds (station-10 / nightclub-5 / shell v15)
Corrects the previous Watch assertion (empty array length was compared incorrectly). Adds six optional procedural Canvas worlds, Living art / Nebula / stylized three-band Spectrum / Still art presentation, unchanged original cover art, accessible selector, local static CSS fallback, motion and reduced-motion policy, and honest source labels. No extra visual downloads, no audio graph, no player command changes except the presentation-only world selector. World selection is session-local and does not touch saved player state. No cinematic video loops are bundled; approved cinematic assets may be introduced later as optional muted, visibility-controlled loops after QA. New tests exercise all six scene renderers with instrumented Canvas calls, static rendering independence, and the motion-policy matrix. The browser gate requires the complete metadata release, then checks world switching, reduced motion and queue continuity; actual browser/phone and visual approval remain separate. No deployment.

## Approved brand sources (station-11 / nightclub-6 / shell v16)
Owner-approved masters, supplied 2026-12-03. Masters are NOT in git or the shipped payload; only the derived files below ship. Regenerate with `python scripts/make-listen-brand-assets.py <app-icon> <logo-card> <out>` (Pillow).

| Role | Original / working file | Size | Bytes | SHA-256 |
|---|---|---|---|---|
| **App-icon master**: PWA icons 192/512, maskable 192/512, apple-touch 180, favicons 16/32/48 + .ico, nav emblem | app-icon.png (robotic HM emblem centred ~70% on flat near-black, no floor reflection) | 1254x1254 | 1,463,228 | ff0f4d5cc5d5ac2e2328dab2101ffcbfea11399a74d23be4de9303bc73464fae |
| **Cinematic logo card** (HM, headphone moose, HEAVY MOOSE, MUSIC / VIDEOS / CINEMA): in-app home hero only | Neon Heavy Moose Cyberpunk Emblem.png (logo-card.png) | 1672x941 | 2,301,935 | be90d22175efae27d75d1389556121ffea476c7dbb5825091bfbcc64adc1a6fb |
| **Share card** (emblem left, HEAVY MOOSE / THE LISTENING ROOM, waveform): Open Graph / Twitter image | share-card.png | 1731x909 | 1,683,321 | 9411303ac0407e063408528d09bb555b147fb7569e4c5e2ac07e57346d6d8f69 |
| Reference only, superseded for icons: same emblem with a floor reflection | Neon Heavy Moose Emblem.png (emblem.png) | 1254x1254 | 1,836,011 | 3f2e44906bd32a9d78b0d79c829d5de7dfa4636f1acebfa15b8d30e77fe541d2 |

Brand sheets ("Heavy Moose Neon Brand Asset Suite-1", "...Board-2") are style references only and are not shipped. The canonical palette stays #09060F / #181025 / #30154B / #FF55CD / #52F5EC / #A66CFF (sheet 1); sheet 2's variant hexes are not canonical. heavy_moose_after_dark_brand_kit.zip is superseded by these masters and is not needed.

Derived files (total 272719 bytes, budget 400 KiB, enforced by scripts/test-listen-brand.mjs):

| File | Pixels | Bytes |
|---|---|---|
| listen/icon-192.png | 192x192 | 8094 |
| listen/icon-512.png | 512x512 | 37647 |
| listen/icon-maskable-192.png | 192x192 | 7189 |
| listen/icon-maskable-512.png | 512x512 | 33258 |
| listen/apple-touch-icon.png | 180x180 | 7314 |
| listen/favicon-16.png | 16x16 | 665 |
| listen/favicon-32.png | 32x32 | 1955 |
| listen/favicon-48.png | 48x48 | 3827 |
| listen/favicon.ico | 48x48 | 6581 |
| listen/hm-emblem-96.webp | 96x96 | 2424 |
| listen/brand/heavy-moose-cinema-1024.webp | 1024x576 | 68984 |
| listen/brand/heavy-moose-cinema-640.webp | 640x360 | 33756 |
| listen/og-card.jpg | 1200x630 | 61025 |

- **Pad colour** is sampled from the app-icon master's corners (#07030e), not assumed.
- **Any-purpose icons** (192/512) and **apple-touch** (180): the full app-icon master.
- **Maskable** (192/512): the master's antler tips reach 0.427 of the width from centre, just past the 0.40 safe circle, so the master is scaled to 92% on its own background (tips at about 0.393). Verified: no non-pad pixels outside radius 0.42, and a circle/squircle/rounded/square mask render in scripts/e2e-listen-brand.mjs.
- **Favicons and the 96 px nav emblem**: the master with the outer 10% of empty background cropped (the glyph spans 12-88%) so the moose reads at 16-46 px.
- **Hero:** the logo card, uncropped (object-fit contain), is the first section on Home: 640w WebP on phones, 1024w on desktop, max 320 px tall so Shuffle stays above the fold.
- **Open Graph / Twitter:** og-card.jpg 1200x630 from the share card, scaled to 1200 wide and centre-cropped to 630 tall (1.904:1 source, so under 1 px is trimmed; text and emblem keep wide margins). Tags use absolute https://listen.heavymoose.com/og-card.jpg with og:image:width/height and twitter:card summary_large_image.
- **Splash:** the installed-PWA splash comes from the manifest background #09060F plus the 512 icon; there are no separate startup images.
- **Precache:** the SW precaches only the small brand files (ico, favicon-32, apple-touch, maskable-192, hero-640). The 512 icons, hero-1024 and OG card load on demand.
- The main site's shared assets/favicon/ files are untouched; the Listening Room ships its own apple-touch-icon.png.
