#!/usr/bin/env bash
# Host-side end-to-end checks on an Android emulator (SIMULATED device, real network).
# Usage: emulator-e2e.sh <apk> <out-dir> [locked-minutes] [long-pause-minutes]
# Every check below is REQUIRED: any failure exits non-zero. Evidence goes to <out-dir>.
# Works with the debug APK and with the signed (non-debuggable) test APK: diagnostics are read from
# the device log (test builds mirror them there), not with run-as. Nothing here touches production.
set -euo pipefail
APK="$1"; OUT="$2"
LOCKED_MIN="${3:-${HM_LOCKED_MINUTES:-10}}"
LONG_PAUSE_MIN="${4:-${HM_LONG_PAUSE_MINUTES:-12}}"
PKG=com.heavymoose.listen
mkdir -p "$OUT"
: > "$OUT/e2e.log"
log() { echo "[e2e $(date +%H:%M:%S)] $*" | tee -a "$OUT/e2e.log"; }
diag() { adb logcat -d -v raw -s HMDiag:I | grep '^{' || true; }
count() { diag | grep -c "$1" || true; }
last() { diag | grep "$1" | tail -n 1; }
field() { sed -n "s/.*\"$1\":\"\{0,1\}\([^\",}]*\).*/\1/p"; }
fail() { log "FAIL: $*"; diag > "$OUT/diagnostics.jsonl" || true; adb shell dumpsys media_session > "$OUT/media-session-at-failure.txt" || true; exit 1; }
require() { local what="$1"; shift; if "$@"; then log "ok: $what"; else fail "$what"; fi; }
session() { adb shell dumpsys media_session; }
playing() { session | grep -A30 "package=$PKG" | grep -q "state=PlaybackState {state=PLAYING\|state=3,"; }
key() { adb shell cmd media_session dispatch "$1" >/dev/null; }
now_track() { last '"e":"transition"' | field to; }
# Playback position (not "buffered position") from the session's PlaybackState. It is the value at the
# last state update, which is exact while paused and right after a play/pause transition.
position_ms() { adb shell dumpsys media_session | grep -A30 "package=$PKG" | sed -n 's/.*PlaybackState {state=[A-Z_]*([0-9]*), position=\([0-9]*\),.*/\1/p' | head -n1; }
wait_for() { local secs="$1"; shift; for _ in $(seq 1 "$secs"); do if "$@"; then return 0; fi; sleep 1; done; return 1; }
net() { adb shell svc wifi "$1"; adb shell svc data "$1"; }

# 0. Install the exact APK under test and start from a clean state.
adb install -r "$APK" >/dev/null 2>&1 || { adb uninstall $PKG >/dev/null 2>&1 || true; adb install "$APK" >/dev/null; }
adb shell pm clear $PKG >/dev/null
adb shell appops reset $PKG >/dev/null 2>&1 || true  # no test app-op grants: real platform focus policy
adb logcat -G 16M >/dev/null 2>&1 || true
adb logcat -c
SHA=$(sha256sum "$APK" | cut -c1-64)
DEVICE_SHA=$(adb exec-out "cat \$(pm path $PKG | head -n1 | cut -d: -f2)" | sha256sum | cut -c1-64)
log "installed $SHA (on device: $DEVICE_SHA) api=$(adb shell getprop ro.build.version.sdk | tr -d '\r')"
require "installed binary is the APK under test" [ "$SHA" = "$DEVICE_SHA" ]

# 1. Discovery: the way Android Auto finds media apps (MediaBrowserService intent + car metadata).
adb shell cmd package query-services -a android.media.browse.MediaBrowserService > "$OUT/media-browser-services.txt"
require "discoverable as a MediaBrowserService" grep -q "name=$PKG.playback.PlaybackService" "$OUT/media-browser-services.txt"
adb shell dumpsys package $PKG > "$OUT/dumpsys-package.txt"

# 2. Nonstop Shuffle everything from a cold start, then leave the app.
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard || true
adb shell am start -W -n $PKG/.ui.MainActivity --es com.heavymoose.listen.AUTOPLAY shuffle >/dev/null
require "started playing" wait_for 60 bash -c "adb logcat -d -v raw -s HMDiag:I | grep -q '\"e\":\"is_playing\",\"value\":true'"
adb shell input keyevent KEYCODE_HOME
session > "$OUT/media-session-playing.txt"
require "Heavy Moose is the system media button session" grep -q "Media button session is $PKG" "$OUT/media-session-playing.txt"
CATALOG_TRACKS=$(last '"e":"catalog_fetched"' | field tracks)
QUEUE=$(last '"cmd":"set_queue"' | field items)
SHUFFLE_SIZE=$(last '"e":"shuffle_cycle_start"' | field size)
log "catalog tracks=$CATALOG_TRACKS shuffle-all queue=$SHUFFLE_SIZE"
require "Shuffle everything covers the whole current catalog" bash -c "[ -n '$CATALOG_TRACKS' ] && [ '$SHUFFLE_SIZE' = '$CATALOG_TRACKS' ]"

# 3. Incoming phone call (emulator telephony): held back during the call, resumes after hang-up.
before=$(count '"e":"playback_suppressed"\|"reason":"audio_focus_loss"')
restored_before=$(count '"e":"audio_focus_restored"')
adb emu gsm call 5551234 >/dev/null; sleep 6
session > "$OUT/media-session-during-call.txt"
require "call interrupted playback" [ "$(count '"e":"playback_suppressed"\|"reason":"audio_focus_loss"')" -gt "$before" ]
adb emu gsm cancel 5551234 >/dev/null
require "playback restored after the call" wait_for 20 bash -c "[ \$(adb logcat -d -v raw -s HMDiag:I | grep -c '\"e\":\"audio_focus_restored\"') -gt $restored_before ]"
require "playing again after the call" wait_for 20 playing

# 4. Extended locked-screen listening: screen off, no app, natural song endings only.
adb shell input keyevent KEYCODE_SLEEP
autos_before=$(count '"reason":"auto"')
problems_before=$(count '"e":"skipped_unplayable"\|"e":"automatic_pause"')
log "screen off for ${LOCKED_MIN} min"
sleep $((LOCKED_MIN * 60))
autos=$(( $(count '"reason":"auto"') - autos_before ))
session > "$OUT/media-session-after-locked.txt"
adb shell dumpsys power | grep -E "mWakefulness=" > "$OUT/power.txt" || true
need=$(( LOCKED_MIN / 6 )); [ "$need" -ge 1 ] || need=1
log "locked ${LOCKED_MIN} min: automatic song transitions $autos (need >= $need)"
require "still playing after the locked period" playing
require "songs advanced by themselves while locked" [ "$autos" -ge "$need" ]
require "no skipped songs or automatic pauses while locked" [ "$(count '"e":"skipped_unplayable"\|"e":"automatic_pause"')" -eq "$problems_before" ]

# 5. Mid-song dead zone on the real network: 45 s with no network part-way into a song, then back.
#    Required: no skip, playing again, same recording, no restart from the beginning.
adb emu network speed 96:96 >/dev/null
key next
sleep 25
T5=$(now_track); P5=$(position_ms)
mid=$(diag | grep '"e":"playback_state","state":"buffering"' | grep "\"track\":\"$T5\"" | sed -n 's/.*"positionMs":\([0-9]*\).*/\1/p' | awk '$1>3000' | wc -l)
log "throttled: track=$T5 position=${P5}ms mid-song buffering events=$mid"
net disable; sleep 45
require "nothing skipped during the dead zone" [ "$(now_track)" = "$T5" ]
net enable; adb emu network speed full >/dev/null
require "playing again after the dead zone" wait_for 120 playing
sleep 5
P5b=$(position_ms)
log "recovered: track=$(now_track) position=${P5b}ms"
require "same recording after network recovery" [ "$(now_track)" = "$T5" ]
require "did not restart the recording from the beginning" [ "${P5b:-0}" -ge "$(( ${P5:-0} - 2000 ))" ]
# Not a gate here: on current emulator images `adb emu network speed` does not throttle the virtio
# Wi-Fi/cellular path (measured 2026-12-02: 110 s at "32 kbps" with no stall), and the app buffers up to
# 240 s, so a host-side dead zone usually lands inside the buffer. Genuine mid-song buffer exhaustion and
# recovery is gated by the instrumented BufferExhaustionTest (local server streaming below the bitrate).
log "observed mid-song buffer exhaustion on the emulator link: $mid event(s) (informational; see BufferExhaustionTest)"

# 6. Long pause, then resume from a hardware/Bluetooth-style media key with the screen off.
key pause; sleep 3
T6=$(now_track); P6=$(position_ms)
log "paused at $T6 ${P6}ms; waiting ${LONG_PAUSE_MIN} min"
sleep $((LONG_PAUSE_MIN * 60))
require "stayed paused during the long pause" bash -c "! adb shell dumpsys media_session | grep -A30 'package=$PKG' | grep -q 'state=PLAYING'"
key play
require "media key resumed after the long pause" wait_for 60 playing
sleep 3; P6b=$(position_ms)
log "after long pause: $(now_track) ${P6b}ms"
require "same recording after the long pause" [ "$(now_track)" = "$T6" ]
require "same position after the long pause" bash -c "[ ${P6b:-0} -ge $(( ${P6:-0} - 3000 )) ] && [ ${P6b:-0} -le $(( ${P6:-0} + 15000 )) ]"

# 7. Process death while paused (as Android's memory manager does), then a controller-only start:
#    a media key with no Activity, screen off. Playback resumption must restore the same song.
key pause; sleep 5
T7=$(now_track); P7=$(position_ms)
PID=$(adb shell pidof $PKG | tr -d '\r')
adb shell am kill $PKG >/dev/null 2>&1 || true; sleep 2
if adb shell pidof $PKG >/dev/null 2>&1; then
  adb root >/dev/null 2>&1 && sleep 3 && adb wait-for-device && adb shell kill -9 "$(adb shell pidof $PKG | tr -d '\r')" || true
  sleep 2
fi
# The system may restart the (sticky) service in a new process right away: what matters is that the
# process that was playing died.
NEWPID=$(adb shell pidof $PKG 2>/dev/null | tr -d '\r' || true)
log "process before kill: $PID; after: ${NEWPID:-none}"
require "process $PID is gone" bash -c "[ -n '$PID' ] && [ '$NEWPID' != '$PID' ]"
key play
require "controller-only start resumed playback after process death" wait_for 60 playing
sleep 3
T7b=$(now_track); P7b=$(position_ms)
log "after process death: playing $T7b ${P7b}ms (was $T7 ${P7}ms); service_create events: $(count '"e":"service_create"')"
require "playback resumption restored the same recording" [ "$T7b" = "$T7" ]
require "playback resumption restored the position" [ "${P7b:-0}" -ge "$(( ${P7:-0} - 3000 ))" ]
require "no Activity was started" bash -c "! adb shell dumpsys activity activities | grep -q 'mResumedActivity.*$PKG'"
key pause

adb shell input keyevent KEYCODE_WAKEUP
diag > "$OUT/diagnostics.jsonl"
grep -E '"e":"(player_error|skipped_unplayable|automatic_pause)"' "$OUT/diagnostics.jsonl" > "$OUT/problems.jsonl" || true
log "events after restart: $(wc -l < "$OUT/diagnostics.jsonl"); player errors/automatic pauses logged: $(wc -l < "$OUT/problems.jsonl")"
log "PASS"
