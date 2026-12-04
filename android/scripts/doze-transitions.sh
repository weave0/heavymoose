#!/usr/bin/env bash
# Locked-phone, Doze-forced consecutive transitions on the REAL network (SIMULATED device).
# Usage: doze-transitions.sh <apk> <out-dir> [transitions=12] [skim-ms=20000]
# The screen is off, the device is forced into deep Doze (dumpsys deviceidle force-idle) and the battery
# is "unplugged"; the app then has to fetch and start each next song from listen.heavymoose.com by itself.
# The test-build hook TEST_SKIM_MS starts each song <skim-ms> before its end so N natural end-of-song
# transitions take minutes instead of hours (the transition itself is untouched: ExoPlayer's playlist
# advances on its own, with no Activity, JavaScript or WebView). Every check is required.
set -euo pipefail
APK="$1"; OUT="$2"; N="${3:-12}"; SKIM="${4:-20000}"
PKG=com.heavymoose.listen
mkdir -p "$OUT"; : > "$OUT/doze.log"
log() { echo "[doze $(date +%H:%M:%S)] $*" | tee -a "$OUT/doze.log"; }
diag() { adb logcat -d -v raw -s HMDiag:I | grep '^{' || true; }
count() { diag | grep -c "$1" || true; }
cleanup() { adb shell dumpsys deviceidle unforce >/dev/null 2>&1 || true; adb shell dumpsys battery reset >/dev/null 2>&1 || true; }
fail() { log "FAIL: $*"; diag > "$OUT/diagnostics.jsonl" || true; adb shell dumpsys deviceidle > "$OUT/deviceidle-at-failure.txt" 2>&1 || true; cleanup; exit 1; }
require() { local what="$1"; shift; if "$@"; then log "ok: $what"; else fail "$what"; fi; }
playing() { adb shell dumpsys media_session | grep -A30 "package=$PKG" | grep -q "state=PlaybackState {state=PLAYING"; }
deep() { adb shell dumpsys deviceidle get deep | tr -d '\r'; }

adb install -r "$APK" >/dev/null 2>&1 || { adb uninstall $PKG >/dev/null 2>&1 || true; adb install "$APK" >/dev/null; }
adb shell pm clear $PKG >/dev/null
adb shell appops reset $PKG >/dev/null 2>&1 || true
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS 2>/dev/null || true
adb logcat -G 16M >/dev/null 2>&1 || true; adb logcat -c
SHA=$(sha256sum "$APK" | cut -c1-64)
DEVICE_SHA=$(adb exec-out "cat \$(pm path $PKG | head -n1 | cut -d: -f2)" | sha256sum | cut -c1-64)
log "apk $SHA device $DEVICE_SHA api=$(adb shell getprop ro.build.version.sdk | tr -d '\r') transitions=$N skim=${SKIM}ms"
require "installed binary is the APK under test" [ "$SHA" = "$DEVICE_SHA" ]
adb shell svc wifi enable; adb shell svc data enable

adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard || true
adb shell am start -W -n $PKG/.ui.MainActivity --es com.heavymoose.listen.AUTOPLAY shuffle --el com.heavymoose.listen.TEST_SKIM_MS "$SKIM" >/dev/null
for _ in $(seq 1 60); do diag | grep -q '"e":"is_playing","value":true' && break; sleep 1; done
require "started playing" bash -c "adb logcat -d -v raw -s HMDiag:I | grep -q '\"e\":\"is_playing\",\"value\":true'"
require "test skim hook active" bash -c "adb logcat -d -v raw -s HMDiag:I | grep -q '\"e\":\"test_skim_enabled\"'"
adb shell input keyevent KEYCODE_HOME; sleep 2

# Lock the phone and force deep Doze.
adb shell dumpsys battery unplug
adb shell dumpsys deviceidle enable >/dev/null
adb shell input keyevent KEYCODE_SLEEP; sleep 3
adb shell dumpsys deviceidle force-idle deep | tee -a "$OUT/doze.log"
require "device is in deep Doze" bash -c "[ \"\$(adb shell dumpsys deviceidle get deep | tr -d '\r')\" = IDLE ]"
require "screen is off" bash -c "adb shell dumpsys power | grep -q 'mWakefulness=Asleep\|mWakefulness=Dozing'"
autos_before=$(count '"e":"transition".*"reason":"auto"')
problems_before=$(count '"e":"automatic_pause"\|"e":"skipped_unplayable"')
deadline=$(( $(date +%s) + N * (SKIM / 1000 + 40) + 60 ))
idle_samples=0; idle_ok=0
while :; do
  autos=$(( $(count '"e":"transition".*"reason":"auto"') - autos_before ))
  [ "$autos" -ge "$N" ] && break
  [ "$(date +%s)" -gt "$deadline" ] && break
  idle_samples=$((idle_samples+1)); [ "$(deep)" = IDLE ] && idle_ok=$((idle_ok+1))
  sleep 10
done
log "automatic transitions while locked in Doze: $autos (need >= $N); deep-idle samples IDLE $idle_ok/$idle_samples"
diag > "$OUT/diagnostics.jsonl"
grep '"e":"transition"' "$OUT/diagnostics.jsonl" > "$OUT/transitions.jsonl" || true
doze_true=$(grep '"reason":"auto"' "$OUT/transitions.jsonl" | grep -c '"doze":true' || true)
log "auto transitions logged with doze=true: $doze_true; player errors: $(grep -c '"e":"player_error"' "$OUT/diagnostics.jsonl" || true)"
require "$N or more consecutive automatic transitions while locked and in Doze" [ "$autos" -ge "$N" ]
require "Doze held for the run (device reported deep IDLE in most samples)" [ "$idle_ok" -ge $(( idle_samples * 3 / 4 )) ]
require "transitions happened inside Doze" [ "$doze_true" -ge $(( N / 2 )) ]
require "no automatic pauses or skipped songs" [ "$(count '"e":"automatic_pause"\|"e":"skipped_unplayable"')" -eq "$problems_before" ]
require "still playing at the end" playing
require "screen stayed off" bash -c "adb shell dumpsys power | grep -q 'mWakefulness=Asleep\|mWakefulness=Dozing'"
cleanup
adb shell input keyevent KEYCODE_WAKEUP
adb shell cmd media_session dispatch pause >/dev/null || true
log "PASS"
