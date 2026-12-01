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

GitHub Actions (`.github/workflows/android.yml`) runs the same on free hosted runners and uploads the debug
APK and test evidence as artifacts. It never deploys anything.

## Signing (test builds)

`assembleRelease` signs only when these environment variables point at a keystore **outside the repo**:
`HM_KEYSTORE`, `HM_KEYSTORE_PASSWORD`, optional `HM_KEY_ALIAS` (default `hm-test`), `HM_KEY_PASSWORD`.
The owner's test keystore lives on WeaverASUS under `C:\Users\brett\hm-release\android\` and is never
committed (`*.jks`, `*.keystore` are git-ignored). Keep using the same keystore so updates install over the
previous test build; a debug-signed APK from CI is a different signature and requires uninstalling first.

## Installing on a phone (sideload, no Play Store)

1. Copy the APK to the phone and open it; allow "Install unknown apps" for that file manager/browser.
2. Android Auto shows sideloaded media apps only after enabling **Unknown sources** once:
   Android Auto settings → tap *Version* ~10 times → ⋮ → *Developer settings* → *Unknown sources* on.
   Then *Customise launcher* → tick Heavy Moose.

No Google Play registration was made (that requires the owner's explicit approval and a one-time fee).
