# Heavy Moose Listening Room — native Android app (test build)

Kotlin + Jetpack Media3 (ExoPlayer, MediaLibraryService/MediaLibrarySession). Streams the published
catalog at https://listen.heavymoose.com/catalog.json — no audio is bundled, copied or committed.

Docs: `docs/android-native-architecture.md`, `docs/android-diagnostics.md`,
`docs/android-acceptance-checklist.md`, `docs/android-test-evidence.md`,
`docs/listening-room-pwa-media-session-findings.md`.

## Build

Requirements: JDK 17+ (21 used), Android SDK platform 36 + build-tools.

```
cd android
./gradlew :app:testDebugUnitTest :app:assembleDebug          # unit + Robolectric tests, debug APK
./gradlew :app:connectedDebugAndroidTest                      # instrumented tests on a running emulator/phone
bash scripts/emulator-e2e.sh app/build/outputs/apk/debug/app-debug.apk build-e2e 10   # host-side e2e
```

GitHub Actions (`.github/workflows/android.yml`) runs the same on free hosted runners (emulators API 34 and
35) and uploads the debug APK and test evidence as artifacts. It never deploys anything. The CI debug APK is
for inspection only: it is debug-signed, so it is **not** an update for the owner-signed test release.

`emulator-e2e.sh` treats every check as required (non-zero exit on any failure): discovery, Shuffle everything
covering the whole live catalog, a GSM call, an extended locked run with natural transitions, mid-song
recovery on a throttled link with a 45 s dead zone, a long pause resumed by a media key, and process death
followed by a controller-only (media key, no Activity) start.

### Testing the exact signed test APK
Test builds keep in-process test hooks (`BuildConfig.TEST_HOOKS`: fixture-catalog override, AUTOPLAY launch
extra, diagnostics mirrored to logcat tag `HMDiag`), so the suites run against the signed binary itself:

```
./gradlew -PhmTestBuildType=release :app:assembleRelease :app:assembleReleaseAndroidTest   # with HM_* env set
adb install -r app/build/outputs/apk/release/app-release.apk
adb install -r -t app/build/outputs/apk/androidTest/release/app-release-androidTest.apk
adb shell am instrument -w -r com.heavymoose.listen.test/androidx.test.runner.AndroidJUnitRunner
bash scripts/emulator-e2e.sh app/build/outputs/apk/release/app-release.apk e2e-out 15 12
```
The e2e script records the SHA-256 of the APK and of the copy installed on the device and fails if they differ.

## Signing (test builds)

`assembleRelease` signs only when these environment variables point at a keystore **outside the repo**:
`HM_KEYSTORE`, `HM_KEYSTORE_PASSWORD`, optional `HM_KEY_ALIAS` (default `hm-test`), `HM_KEY_PASSWORD`.
The owner's test keystore lives on WeaverASUS under `C:\Users\brett\hm-release\android\` and is never
committed (`*.jks`, `*.keystore` are git-ignored). Keep using the same keystore so updates install over the
previous test build (0.1.0-test → 0.1.1-test → 0.2.0-test → 0.2.1-test → 0.2.2-test install as updates); a debug-signed APK from CI is a different
signature and requires uninstalling first, which deletes the saved collection.

## Installing on a phone (sideload, no Play Store)

1. Copy the APK to the phone and open it; allow "Install unknown apps" for that file manager/browser.
2. Android Auto shows sideloaded media apps only after enabling **Unknown sources** once:
   Android Auto settings → tap *Version* ~10 times → ⋮ → *Developer settings* → *Unknown sources* on.
   Then *Customise launcher* → tick Heavy Moose.

No Google Play registration was made (that requires the owner's explicit approval and a one-time fee).

## 0.2.3-test (2026-12-03)

Background update notification (versionCode 6). WorkManager checks `latest.json` about once a day (any
network, battery not low, no identifiers) and posts one silent "Heavy Moose update available" notification
per new versionCode; tapping it opens the in-app download → verify → installer flow. It never downloads in
the background and never touches playback. Notification permission is asked the first time you press Play;
⋮ → **Update notifications** turns the check off. Evidence: `scripts/update-notify.sh`, and
`docs/android-distribution-and-updates.md` §2b. Dependency added: `androidx.work:work-runtime:2.10.5`.

## 0.2.2-test (2026-12-03)

In-app updates (versionCode 5). The app reads `https://listen.heavymoose.com/android/latest.json` on launch
at most once a day (or ⋮ → Check for updates), offers **Update** only for a higher versionCode of this package
signed by the same certificate, downloads after the tap, verifies SHA-256 and signer, and hands the APK to
Android's package installer (the listener confirms). New permission: `REQUEST_INSTALL_PACKAGES`. Design,
privacy and evidence: `docs/android-distribution-and-updates.md`; e2e: `scripts/update-flow.sh`.
`-PhmVersionCode/-PhmVersionName` exist only to build a "next version" for that test.

## 0.2.1-test (2026-12-03)

Same engine as 0.2.0-test. Android 15 draws apps edge to edge (targetSdk 35), which hid the After Dark header
under the action bar. The screen now has no action bar: the header carries the overflow menu (⋮), and the
layout pads for the status and navigation bars on every Android version. versionCode 4.

## 0.2.0-test (2026-12-03)
- Architecture decision (native engine, After Dark native screen; WebView UI deferred): `docs/android-hybrid-decision.md`.
- Locked + Doze transitions on the real network: `scripts/doze-transitions.sh <apk> <out> [n=12] [skim-ms=20000]`
  (screen off, battery unplugged, `dumpsys deviceidle force-idle deep`; every check required).
- Owner phone test kit: `C:\Users\brett\hm-release\android\PHONE-TEST-KIT.md` (not in git).
- Distribution and in-app updates (implemented; download page in a preview candidate, not published): `docs/android-distribution-and-updates.md`.
