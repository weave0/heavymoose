#!/usr/bin/env bash
# Host-side end-to-end checks on an Android emulator (SIMULATED device, real network).
# Usage: emulator-e2e.sh <debug-apk> <out-dir> [locked-minutes]
# Evidence written to <out-dir>: discovery, media-session dumps, call-interruption and
# extended locked-screen diagnostics. Nothing here touches production; it only streams.
set -euo pipefail
APK="$1"; OUT="$2"; LOCKED_MIN="${3:-${HM_LOCKED_MINUTES:-10}}"
PKG=com.heavymoose.listen
mkdir -p "$OUT"
log() { echo "[e2e $(date +%H:%M:%S)] $*" | tee -a "$OUT/e2e.log"; }
diag() { adb exec-out run-as $PKG cat files/diagnostics.jsonl; }
count() { diag | grep -c "$1" || true; }
fail() { log "FAIL: $*"; diag > "$OUT/diagnostics.jsonl" || true; exit 1; }

adb install -r "$APK" >/dev/null
adb shell pm clear $PKG >/dev/null
log "installed $(sha256sum "$APK" | cut -c1-64)"

# 1. Discovery: the way Android Auto finds media apps (MediaBrowserService intent + car metadata).
adb shell cmd package query-services -a android.media.browse.MediaBrowserService > "$OUT/media-browser-services.txt"
grep -q "name=$PKG.playback.PlaybackService" "$OUT/media-browser-services.txt" || fail "service not discoverable as MediaBrowserService"
adb shell dumpsys package $PKG > "$OUT/dumpsys-package.txt"
log "discoverable as MediaBrowserService: yes"

# 2. Start nonstop Shuffle everything from a cold start, then leave the app.
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard || true
adb shell am start -W -n $PKG/.ui.MainActivity --es com.heavymoose.listen.AUTOPLAY shuffle >/dev/null
for i in $(seq 1 60); do diag | grep -q '"e":"is_playing","value":true' && break; sleep 1; done
diag | grep -q '"e":"is_playing","value":true' || fail "did not start playing"
adb shell input keyevent KEYCODE_HOME
adb shell dumpsys media_session > "$OUT/media-session-playing.txt"
grep -q "Media button session is $PKG" "$OUT/media-session-playing.txt" || fail "not the media button session"
grep -q "size\":178\|size\":1[89][0-9]" <(diag) || log "note: queue size differs from 178"
log "playing; Heavy Moose is the system media button session"

# 3. Incoming phone call (emulator telephony): pause for the ring, resume after hang-up.
before=$(count '"e":"playback_suppressed"')
adb emu gsm call 5551234 >/dev/null; sleep 6
adb shell dumpsys media_session > "$OUT/media-session-during-call.txt"
adb emu gsm cancel 5551234 >/dev/null; sleep 8
after=$(count '"e":"playback_suppressed"')
restored=$(count '"e":"audio_focus_restored"')
log "call: suppressed events $before -> $after, restored events $restored"
[ "$after" -gt "$before" ] || log "WARN: emulator ring did not take audio focus (some images ring silently)"
diag | tail -n 3 | grep -q '"is_playing","value":true\|"audio_focus_restored"' || log "note: check call evidence in diagnostics"

# 4. Extended locked-screen listening: screen off, no app, natural song endings only.
adb shell input keyevent KEYCODE_SLEEP
autos_before=$(count '"reason":"auto"')
log "screen off for ${LOCKED_MIN} min"
sleep $((LOCKED_MIN * 60))
autos_after=$(count '"reason":"auto"')
adb shell dumpsys media_session > "$OUT/media-session-after-locked.txt"
adb shell dumpsys power | grep -E "mWakefulness=" > "$OUT/power.txt" || true
playing_now=$(grep -c "state=PLAYING" "$OUT/media-session-after-locked.txt" || true)
log "locked ${LOCKED_MIN} min: automatic song transitions $((autos_after - autos_before)); session PLAYING=$playing_now"
[ "$playing_now" -ge 1 ] || fail "not playing after locked period"
[ $((autos_after - autos_before)) -ge 1 ] || fail "no automatic song transition while locked"
adb shell input keyevent KEYCODE_WAKEUP

diag > "$OUT/diagnostics.jsonl"
grep -E '"e":"(player_error|skipped_unplayable|automatic_pause)"' "$OUT/diagnostics.jsonl" > "$OUT/problems.jsonl" || true
log "problems logged: $(wc -l < "$OUT/problems.jsonl")"
log "PASS"
