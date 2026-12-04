#!/usr/bin/env bash
# Locked-phone, Doze-forced consecutive transitions with the PUBLIC (hook-free) APK, at REAL song lengths.
# Usage: doze-public.sh <apk> <out-dir> [transitions=12]
# No test hooks exist in this build, so: playback is started by tapping "Shuffle everything" like a listener,
# and transitions are observed from outside the app (dumpsys media_session: title changes while PLAYING).
# The screen is off, the battery "unplugged" and the device forced into deep Doze for the whole run.
set -uo pipefail
APK="$1"; OUT="$2"; N="${3:-12}"; PKG=com.heavymoose.listen
mkdir -p "$OUT"; : > "$OUT/doze.log"; : > "$OUT/samples.tsv"
log() { echo "[doze-public $(date +%H:%M:%S)] $*" | tee -a "$OUT/doze.log"; }
cleanup() { adb shell dumpsys deviceidle unforce >/dev/null 2>&1 || true; adb shell dumpsys battery reset >/dev/null 2>&1 || true; }
fail() { log "FAIL: $*"; adb shell dumpsys media_session > "$OUT/media_session-at-failure.txt" 2>&1 || true; cleanup; exit 1; }
require() { local what="$1"; shift; if "$@"; then log "ok: $what"; else fail "$what"; fi; }
session() { adb shell dumpsys media_session | tr -d '\r' | awk -v p="package=$PKG" 'index($0,p){f=1} f&&/state=PlaybackState/{s=$0} f&&/description=/{d=$0; print s"\t"d; exit}'; }
deep() { adb shell dumpsys deviceidle get deep | tr -d '\r'; }
tap_prefix() { for _ in $(seq 1 30); do timeout 25 adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true
  b=$(adb exec-out cat /sdcard/ui.xml | node -e 'const x=require("fs").readFileSync(0,"utf8");for(const m of x.matchAll(/<node [^>]*>/g)){const n=m[0];const t=(n.match(/ text="([^"]*)"/)||[])[1]||"";if(t.startsWith(process.argv[1])&&/ enabled="true"/.test(n)){const [,a,b,c,d]=n.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).map(Number);console.log(((a+c)>>1)+" "+((b+d)>>1));process.exit(0)}}' "$1" || true)
  [ -n "$b" ] && { adb shell input tap $b; return 0; }; sleep 2; done; return 1; }

adb install -r "$APK" >/dev/null 2>&1 || { adb uninstall $PKG >/dev/null 2>&1 || true; adb install "$APK" >/dev/null; }
adb shell pm clear $PKG >/dev/null; adb shell appops reset $PKG >/dev/null 2>&1 || true
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS 2>/dev/null || true
SHA=$(sha256sum "$APK" | cut -c1-64); DEVICE_SHA=$(adb exec-out "cat \$(pm path $PKG | head -n1 | cut -d: -f2)" | sha256sum | cut -c1-64)
log "apk $SHA device $DEVICE_SHA api=$(adb shell getprop ro.build.version.sdk | tr -d '\r') transitions=$N (real song lengths, no hooks)"
require "installed binary is the APK under test" [ "$SHA" = "$DEVICE_SHA" ]
adb shell svc wifi enable; adb shell svc data enable
adb shell settings put global window_animation_scale 0; adb shell settings put global transition_animation_scale 0; adb shell settings put global animator_duration_scale 0
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard || true
adb shell am start -W -n $PKG/.ui.MainActivity >/dev/null
sleep 4
require "tapped Shuffle everything (as a listener)" tap_prefix "Shuffle everything"
for _ in $(seq 1 60); do session | grep -q "state=PLAYING" && break; sleep 1; done
require "started playing" bash -c "adb shell dumpsys media_session | grep -A40 'package=$PKG' | grep -q 'state=PlaybackState {state=PLAYING'"
adb shell input keyevent KEYCODE_HOME; sleep 2
adb shell dumpsys battery unplug; adb shell dumpsys deviceidle enable >/dev/null
adb shell input keyevent KEYCODE_SLEEP; sleep 3
adb shell dumpsys deviceidle force-idle deep | tee -a "$OUT/doze.log"
require "device is in deep Doze" bash -c "[ \"\$(adb shell dumpsys deviceidle get deep | tr -d '\r')\" = IDLE ]"
require "screen is off" bash -c "adb shell dumpsys power | grep -q 'mWakefulness=Asleep\|mWakefulness=Dozing'"
prev=$(session | cut -f2); transitions=0; samples=0; idle_ok=0; not_playing=0
deadline=$(( $(date +%s) + N * 420 + 300 ))
while [ "$transitions" -lt "$N" ] && [ "$(date +%s)" -le "$deadline" ]; do
  sleep 10
  cur=$(session); title=$(echo "$cur" | cut -f2); st=$(echo "$cur" | cut -f1)
  samples=$((samples+1)); d=$(deep); [ "$d" = IDLE ] && idle_ok=$((idle_ok+1))
  echo "$(date +%H:%M:%S)	$d	$st	$title" >> "$OUT/samples.tsv"
  echo "$st" | grep -q "state=PLAYING\|state=BUFFERING" || not_playing=$((not_playing+1))
  if [ -n "$title" ] && [ "$title" != "$prev" ]; then transitions=$((transitions+1)); log "transition $transitions: ${title#*description=} (deep=$d)"; prev="$title"; fi
done
log "automatic transitions while locked in Doze: $transitions (need >= $N); deep IDLE $idle_ok/$samples samples; samples not playing/buffering: $not_playing"
require "$N or more consecutive automatic transitions while locked and in Doze" [ "$transitions" -ge "$N" ]
require "Doze held for the run" [ "$idle_ok" -ge $(( samples * 3 / 4 )) ]
require "never paused or stopped on its own (every sample PLAYING/BUFFERING)" [ "$not_playing" -eq 0 ]
require "screen stayed off" bash -c "adb shell dumpsys power | grep -q 'mWakefulness=Asleep\|mWakefulness=Dozing'"
cleanup; adb shell input keyevent KEYCODE_WAKEUP; adb shell cmd media_session dispatch pause >/dev/null 2>&1 || true
log "PASS"
