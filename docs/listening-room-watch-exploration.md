# Watch / Cinema — exploration only (December 2, 2026)

## Baseline and isolation

Prototype branch stacked on PR #20 at 5d3287e34220be21f055ecc06c29eee6aed12e21. Production d717a3aa remains untouched. Branch uses existing validation-only pipeline; no production deployment. Source snapshot is artist-site main blob 04fe0166f2d6cf107c3eeb5387a6ce3d4407b8b0, verified 2026-12-02T15:07:26.302Z: 129 public/processed channel uploads; 91 official music-video playlist members. Other channel uploads are not automatically classified as music videos. 17 non-channel records excluded. The earlier listening branch had only 106 entries; do not merge the unrelated artist site to refresh metadata.

## Prototype

Watch is second in navigation, with featured Imma Pirate, bounded 12-item pages, search, latest order, collections and individual Cinema-style detail pages. Only the existing Restricted 03 Bat Attack association (heavy-moose-80s-maybe-included-3 -> mde4tAc-s9o) is confirmed by the listening catalog. The distinct NFVM_dZTZDI Bat Attack is not linked. Poofs for Blazin, Home, Cloudy Fluff, Imma Pirate and others are candidate title matches, not confirmed recording associations. Artwork is unaltered YouTube thumbnails. The direct YouTube action intentionally pauses via the existing userPause path and preserves state; opening Watch/browsing never pauses. Return requires explicit Play. No new iframe is enabled; external YouTube can open its app intentionally. Browser context-menu and cross-tab interactions remain an acceptance gate.

## Metadata and compliance gate

The existing sync verifies channel and public/processed status; youtubePlayable is NOT status.embeddable. It does not retain status.madeForKids. Before adding in-app embeds, extend the existing owner-authorized sync to record embeddable, madeForKids and current status for every video. Validate real iframe playback with the same-origin HTTP Referer, native controls, attribution, minimum 200 x 200 viewport and YouTube error handling. Do not bypass ads or restrictions or allow background video. Provide YouTube terms/privacy disclosures and applicable consent/privacy policy, no client API key, no stream copying. Use privacy-enhanced embeds on explicit activation only. Review YouTube metadata retention (refresh/delete within 30 days for non-authorized API data); prototype fails closed on expiry, excludes stats and does not cache the snapshot in the SW. A production refresh/delete policy, including existing repository metadata retention, is a release gate. Source links: https://developers.google.com/youtube/terms/developer-policies ; https://developers.google.com/youtube/terms/developer-policies-guide ; https://developers.google.com/youtube/iframe_api_reference ; https://support.google.com/youtube/answer/171780.

## Future playback ownership contract

No audio engine edits in prototype. In-app activation must explicitly pause/cancel music intent and retry, snapshot queue/position, mount only one video player, suspend room Media Session handlers during video ownership, and remove iframe on exit, Back, hidden/pagehide or explicit audio resume. Never auto-resume audio. Do not change audio visibility/ended behavior when video is absent. Reject stale iframe callbacks using owner token. Keep Android Media3 untouched; phone-only video route may explicitly pause native player before opening verified URL, never expose video to Android Auto. Actual car and locked-phone tests mandatory. Do not disable YouTube native controls or overlay player.

## Candidate gates

1. Rebase after PR #20 acceptance; compare frozen base media/catalog/backup byte-for-byte.
2. Run Node suite, local full hydrate/build, mobile browser tests with no audio override. Verify PWA cache upgrade, search, Back, focus, direct-link fallback, queue/likes/playlists unchanged and no extra audio session. Test external action in actual Android installed PWA, with interrupted connectivity and hardware controls.
3. Add embed integration only after ownership policy/status review and real player tests; test unavailable/private/blocked/missing-referrer and foreground-only behavior.
4. Build frozen full 196-track payload; preview under a non-main branch using existing release script. Independent reviewer checks exact candidate; physical idle-phone/Android Auto acceptance separate. Never deploy an incomplete preview or merge automatically.

Prototype is a working browse/link experience, not a complete embedded release. No paid services introduced.
