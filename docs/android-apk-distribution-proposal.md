# Proposal: $0 direct APK distribution (for owner approval — nothing published yet)

**Status:** proposal only. heavymoose.com is not changed. No store registration, accounts,
subscriptions or telemetry are added.

## Recommendation
Publish signed test/production APKs on **listen.heavymoose.com/android/** through the existing,
verified Listening Room release path (same Cloudflare static hosting and deployment verification that
ships the web app; no new service). Optionally mirror each APK as a **GitHub Release asset** on
weave0/heavymoose (APK only — it contains code and brand art, never audio).

| | listen.heavymoose.com/android/ (recommended) | GitHub Releases (mirror) |
|---|---|---|
| Cost | $0 (existing static hosting; APK ≈ 5 MB, under the 25 MiB per-file limit) | $0 |
| Brand / trust | Heavy Moose domain the listener already uses | github.com URL |
| Release control | Same approval + `verify-listen-release` gates as the web app | Tag + upload |
| Audio in artifact | None (APK streams from the catalog) | None |

## The download page (one static page, no scripts required)
- Version (e.g. 0.2.0), versionCode, release date, short changelog, minimum Android 8.0.
- **Download button** → `heavymoose-listening-room-<version>.apk`, served with
  `Content-Type: application/vnd.android.package-archive` and `Content-Disposition: attachment`.
- **Integrity:** the APK's SHA-256 and the **signing certificate SHA-256**
  `80551ec8 33c9215d d746e846 c1f64899 a1047d8e 3eada677 09d96a45 e474b92c`, with how to check:
  `apksigner verify --print-certs <apk>` (desktop) or, on the phone, Android refuses any update not
  signed by the same certificate — the first install pins the identity.
- A `SHA256SUMS.txt` beside the APK; optionally the same values in a tiny `android/latest.json`
  (`{"version","versionCode","sha256","signerSha256","url"}`) that a future app build could compare
  against when the listener taps "Check for update" (manual, no background pings, no IDs).
- Install steps (allow "Install unknown apps" for the browser once), what the app does and does not
  collect (local diagnostics only, exported only by the listener), and that Android Auto still needs
  "Unknown sources" in Android Auto developer settings for sideloaded apps.

## Rules that keep it safe
1. Only owner-signed builds with the pinned certificate are published; the CI debug APK never is.
2. Each upload goes through the release script: hash recorded in the release notes, re-downloaded from
   production and compared before announcing.
3. Keystore stays offline on the owner's PC; never in git, CI or Cloudflare.
4. Test builds keep `-test` in the version name and are labelled "test build" on the page.
5. Linking from heavymoose.com is a separate, later decision.
