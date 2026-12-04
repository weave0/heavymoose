#!/usr/bin/env bash
# Hook-free update path on the PUBLIC APK (SIMULATED device). Run right after update-flow.sh has updated a
# private test build in place to the public APK (so the old build's loopback override is still in the prefs).
# Usage: public-check.sh <public.apk> <out-dir> [port=8790]
# Proves: (1) the installed binary is the public APK; (2) test launch extras and the leftover loopback override
# are ignored (0 requests reach a loopback server, AUTOPLAY does nothing); (3) "Check for updates" goes to the
# PRODUCTION manifest over HTTPS (diagnostics saved through Android's own file picker show the update_check
# result for listen.heavymoose.com, which today serves HTML there because /android/ is not published yet).
set -uo pipefail
APK="$1"; OUT="$2"; PORT="${3:-8790}"; PKG=com.heavymoose.listen
mkdir -p "$OUT"; : > "$OUT/public-check.log"
log() { echo "[public $(date +%H:%M:%S)] $*" | tee -a "$OUT/public-check.log"; }
SERVER_PID=""
cleanup() { [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null || true; adb reverse --remove tcp:$PORT >/dev/null 2>&1 || true; }
fail() { log "FAIL: $*"; timeout 25 adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb exec-out cat /sdcard/ui.xml > "$OUT/ui-at-failure.xml" || true; cleanup; exit 1; }
require() { local what="$1"; shift; if "$@"; then log "ok: $what"; else fail "$what"; fi; }
tap_desc() { for _ in $(seq 1 "${TRIES:-20}"); do timeout 25 adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true
  local b; b=$(adb exec-out cat /sdcard/ui.xml | node -e 'const x=require("fs").readFileSync(0,"utf8"),w=process.argv[1];for(const m of x.matchAll(/<node [^>]*>/g)){const n=m[0];const a=k=>(n.match(new RegExp(" "+k+"=\"([^\"]*)\""))||[])[1]||"";if((a("text")===w||a("content-desc")===w)&&a("enabled")==="true"){const [,x1,y1,x2,y2]=a("bounds").match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/).map(Number);console.log(((x1+x2)>>1)+" "+((y1+y2)>>1));process.exit(0)}}' "$1" || true)
  [ -n "$b" ] && { adb shell input tap $b; return 0; }; sleep 1; done; return 1; }
tap_any() { for _ in 1 2 3; do for t in "$@"; do TRIES=3 tap_desc "$t" && return 0; done; done; return 1; }
reqs() { local n; n=$(grep -c " GET \| HEAD " "$OUT/loopback-requests.log" 2>/dev/null); echo "${n:-0}"; }  # grep -c already prints 0 on no match
playing() { adb shell dumpsys media_session | grep -A40 "package=$PKG" | grep -q "state=PlaybackState {state=PLAYING"; }

require "installed binary is the public APK" [ "$(adb exec-out "cat \$(pm path $PKG | head -n1 | cut -d: -f2)" | sha256sum | cut -c1-64)" = "$(sha256sum "$APK" | cut -c1-64)" ]
require "public APK is not debuggable" bash -c "! adb shell dumpsys package $PKG | grep -q 'flags=.*DEBUGGABLE'"
node -e 'require("http").createServer((q,s)=>{console.log(new Date().toISOString(),q.method,q.url);s.writeHead(404);s.end()}).listen(+process.argv[1],"127.0.0.1")' "$PORT" > "$OUT/loopback-requests.log" 2>&1 &
SERVER_PID=$!; sleep 1; adb reverse tcp:$PORT tcp:$PORT >/dev/null
adb shell cmd media_session dispatch pause >/dev/null 2>&1 || true
adb shell input keyevent KEYCODE_HOME; sleep 1; adb shell am force-stop $PKG; adb logcat -c
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard >/dev/null 2>&1 || true
adb shell am start -W -n $PKG/.ui.MainActivity --es com.heavymoose.listen.TEST_UPDATE_MANIFEST "http://127.0.0.1:$PORT/android/latest.json" --es com.heavymoose.listen.AUTOPLAY shuffle --es com.heavymoose.listen.TEST_RUN_UPDATE_WORKER periodic >/dev/null
sleep 10
require "test launch extras ignored: 0 requests to the loopback server" [ "$(reqs)" = 0 ]
require "AUTOPLAY extra ignored (not playing)" bash -c "! adb shell dumpsys media_session | grep -A40 'package=$PKG' | grep -q 'state=PlaybackState {state=PLAYING'"
require "no HMDiag logcat mirror in the public APK" bash -c "[ -z \"\$(adb logcat -d -v raw -s HMDiag:I | grep '^{' )\" ]"
require "open menu" tap_desc "More options"
require "tap Check for updates" tap_any "Check for updates"
sleep 8
require "still 0 requests to the loopback server (leftover test override ignored)" [ "$(reqs)" = 0 ]
adb shell rm -f "/sdcard/Download/heavy-moose-diagnostics-*.txt" >/dev/null 2>&1 || true
require "open menu" tap_desc "More options"
require "tap Save diagnostics to a file" tap_any "Save diagnostics to a file"
sleep 3
require "Android's file picker: Save" tap_any "SAVE" "Save"
sleep 3
F=$(adb shell ls /sdcard/Download/ 2>/dev/null | tr -d '\r' | grep -m1 '^heavy-moose-diagnostics-.*\.txt$' || true)
require "diagnostics saved through the system picker" [ -n "$F" ]
adb pull "/sdcard/Download/$F" "$OUT/public-diagnostics.txt" >/dev/null
grep '"e":"update_check"' "$OUT/public-diagnostics.txt" > "$OUT/update-checks.jsonl" || true
log "update_check events: $(wc -l < "$OUT/update-checks.jsonl"); last: $(tail -1 "$OUT/update-checks.jsonl")"
require "a forced update check ran in the public APK" grep -q '"forced":true' "$OUT/update-checks.jsonl"
require "it reached the production host (HTTPS listen.heavymoose.com, today HTML: not JSON)" bash -c "tail -1 '$OUT/update-checks.jsonl' | grep -qi 'not JSON'"
require "no test-hook events in the public diagnostics" bash -c "! grep -q 'test_skim\|test_state_cleared\|update_worker_run' '$OUT/public-diagnostics.txt'"
cleanup
log "PASS"
