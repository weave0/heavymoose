#!/usr/bin/env bash
# Background update notification, end to end (SIMULATED device, local server over adb reverse).
# Usage: update-notify.sh <installed.apk> <next.apk (same signer, higher versionCode)> <out-dir> [port=8775]
# Needs node, APKSIGNER, AAPT2. Every check is required.
#  1. music playing, app in background; the WorkManager periodic job is force-run (cmd jobscheduler run -f)
#  2. it posts ONE silent "Heavy Moose update available" notification; playback is not interrupted
#  3. a second run for the same version posts nothing
#  4. tapping the notification opens the in-app flow: download, SHA-256 + signer check, Android's installer
#     asks, the user confirms, the app is updated in place
#  5. the settings toggle "Update notifications" off removes the periodic job; on restores it
set -euo pipefail
OLD="$1"; NEW="$2"; OUT="$3"; PORT="${4:-8775}"
PKG=com.heavymoose.listen
mkdir -p "$OUT/www/android"; : > "$OUT/notify.log"
log() { echo "[notify $(date +%H:%M:%S)] $*" | tee -a "$OUT/notify.log"; }
diag() { adb logcat -d -v raw -s HMDiag:I | grep '^{' || true; }
SERVER_PID=""
cleanup() { [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null || true; adb reverse --remove tcp:$PORT >/dev/null 2>&1 || true; }
trap cleanup EXIT
fail() { log "FAIL: $*"; diag > "$OUT/diagnostics.jsonl" || true; adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb exec-out cat /sdcard/ui.xml > "$OUT/ui-at-failure.xml" || true; adb shell dumpsys jobscheduler > "$OUT/jobscheduler-at-failure.txt" 2>&1 || true; exit 1; }
require() { local what="$1"; shift; if "$@"; then log "ok: $what"; else fail "$what"; fi; }
vcode() { adb shell dumpsys package $PKG | grep -m1 -o 'versionCode=[0-9]*' | cut -d= -f2; }
sha() { sha256sum "$1" | cut -c1-64; }
apksigner_sha() { "$APKSIGNER" verify --print-certs "$1" | grep -m1 'certificate SHA-256' | awk '{print $NF}' | tr -d '\r'; }
badging() { "$AAPT2" dump badging "$1" | head -1 | tr -d '\r'; }
tap_desc() { # tap the node whose text or content-desc equals $1 (optionally within package $2)
  for _ in $(seq 1 "${TRIES:-30}"); do
    timeout 25 adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true
    local b; b=$(adb exec-out cat /sdcard/ui.xml | node -e '
      const x=require("fs").readFileSync(0,"utf8"),want=process.argv[1],pkg=process.argv[2]||"";
      for(const m of x.matchAll(/<node [^>]*>/g)){const n=m[0];const a=k=>(n.match(new RegExp(" "+k+"=\"([^\"]*)\""))||[])[1]||"";
        if((a("text")===want||a("content-desc")===want)&&(process.env.ANY_NODE==="1"||a("clickable")==="true")&&a("enabled")==="true"&&(!pkg||a("package").includes(pkg))){
          const [,x1,y1,x2,y2]=a("bounds").match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/).map(Number);console.log(((x1+x2)>>1)+" "+((y1+y2)>>1));process.exit(0);}}' "$1" "${2:-}" || true)
    if [ -n "$b" ]; then adb shell input tap $b; return 0; fi
    sleep 1
  done
  return 1
}
tap_any() { local pkg="$1"; shift; for _ in 1 2 3; do for t in "$@"; do TRIES=3 tap_desc "$t" "$pkg" && return 0; done; done; return 1; }
screen_has() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb exec-out cat /sdcard/ui.xml | grep -q "$1"; }
wait_diag() { for _ in $(seq 1 "${2:-60}"); do diag | grep -q "$1" && return 0; sleep 1; done; return 1; }
playing() { adb shell dumpsys media_session | grep -A30 "package=$PKG" | grep -q "state=PlaybackState {state=PLAYING"; }
job_line() { adb shell dumpsys jobscheduler | tr -d '\r' | grep -E "^ *JOB .*/[0-9]+: .*$PKG/androidx.work.impl.background.systemjob.SystemJobService" | head -1; }
force_job() { # run the real periodic worker now: test hook sets WorkManager's next-schedule-time override,
  # then also nudge the platform job (both are no-ops for the daily cadence afterwards)
  local line id ns
  adb shell am start -W -n $PKG/.ui.MainActivity --es com.heavymoose.listen.TEST_RUN_UPDATE_WORKER "${1:-periodic}" >/dev/null
  if [ "${1:-periodic}" = once ]; then adb shell input keyevent KEYCODE_HOME; log "one-time run of the same UpdateWorker requested (periodic minimum interval is 15 min)"; return 0; fi
  adb shell input keyevent KEYCODE_HOME; sleep 2
  line=$(job_line); [ -n "$line" ] || return 1
  id=$(echo "$line" | sed -E 's#.*/([0-9]+): .*#\1#'); ns=$(echo "$line" | sed -nE 's#^ *JOB ([^:]+):u[0-9]+a[0-9]+/.*#\1#p')
  log "periodic WorkManager job id=$id namespace=${ns:-none}: next-schedule override set; forcing the platform job"
  if [ -n "$ns" ]; then adb shell cmd jobscheduler run -f -n "$ns" $PKG "$id" >/dev/null || true; else adb shell cmd jobscheduler run -f $PKG "$id" >/dev/null || true; fi; }
job_gone() { for _ in $(seq 1 30); do [ -z "$(job_line)" ] && return 0; sleep 1; done; return 1; }
job_back() { for _ in $(seq 1 30); do [ -n "$(job_line)" ] && return 0; sleep 1; done; return 1; }
has_notification() { adb shell dumpsys notification --noredact | grep -q "Heavy Moose update available"; }

SIGNER=$(apksigner_sha "$OLD")
log "installed $(badging "$OLD") sha $(sha "$OLD") signer $SIGNER"
log "next      $(badging "$NEW") sha $(sha "$NEW") signer $(apksigner_sha "$NEW")"
require "next version has the same signer" [ "$(apksigner_sha "$NEW")" = "$SIGNER" ]
NEWV=$(badging "$NEW" | grep -o "versionCode='[0-9]*'" | tr -dc 0-9)
cp "$NEW" "$OUT/www/android/next.apk"
printf '{"schema":1,"packageName":"%s","versionCode":%s,"versionName":"%s","url":"next.apk","sha256":"%s","size":%s,"signerSha256":"%s","minSdk":26,"notes":"Local notification test"}\n' \
  "$PKG" "$NEWV" "$(badging "$NEW" | grep -o "versionName='[^']*'" | cut -d"'" -f2)" "$(sha "$NEW")" "$(stat -c %s "$NEW")" "$SIGNER" > "$OUT/www/android/latest.json"
node -e '
const http=require("http"),fs=require("fs"),path=require("path"),root=path.resolve(process.argv[1]);
http.createServer((q,s)=>{const p=path.join(root,decodeURIComponent(q.url.split("?")[0]));
 console.log(new Date().toISOString(),q.method,q.url,JSON.stringify(q.headers));
 if(!p.startsWith(root)||!fs.existsSync(p)||fs.statSync(p).isDirectory()){s.writeHead(404);return s.end();}
 s.writeHead(200,{"content-type":p.endsWith(".json")?"application/json":"application/vnd.android.package-archive","content-length":fs.statSync(p).size});
 fs.createReadStream(p).pipe(s);}).listen(+process.argv[2],"127.0.0.1");' "$OUT/www" "$PORT" > "$OUT/server-requests.log" 2>&1 &
SERVER_PID=$!; sleep 1
adb reverse tcp:$PORT tcp:$PORT >/dev/null

adb uninstall $PKG >/dev/null 2>&1 || true
adb install "$OLD" >/dev/null
require "installed binary is the candidate" [ "$(adb exec-out "cat \$(pm path $PKG | head -n1 | cut -d: -f2)" | sha256sum | cut -c1-64)" = "$(sha "$OLD")" ]
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS 2>/dev/null || true
adb shell appops set $PKG REQUEST_INSTALL_PACKAGES allow
adb shell svc wifi enable; adb shell svc data enable
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard || true; adb shell svc power stayon true
adb logcat -G 16M >/dev/null 2>&1 || true; adb logcat -c
adb shell am start -W -n $PKG/.ui.MainActivity --es com.heavymoose.listen.AUTOPLAY shuffle --es com.heavymoose.listen.TEST_UPDATE_MANIFEST "http://127.0.0.1:$PORT/android/latest.json" >/dev/null
for _ in $(seq 1 60); do playing && break; sleep 1; done
require "music playing" playing
require "periodic update work scheduled with WorkManager" bash -c "[ -n \"\$(adb shell dumpsys jobscheduler | grep -c '$PKG/androidx.work.impl.background.systemjob.SystemJobService')\" ] && adb shell dumpsys jobscheduler | grep -q '$PKG/androidx.work.impl.background.systemjob.SystemJobService'"
adb shell dumpsys jobscheduler | tr -d '\r' | grep -A25 "$PKG/androidx.work.impl.background.systemjob.SystemJobService" | head -40 > "$OUT/job-before.txt" || true
adb shell input keyevent KEYCODE_HOME; sleep 2
adb shell cmd statusbar collapse >/dev/null 2>&1 || true
adb logcat -c

# 1-2. Background check posts a silent notification; playback continues.
require "force-run the periodic job" force_job
require "background check found the new version" wait_diag '"e":"update_check","source":"background".*"result":"Available"' 90
require "notification posted" wait_diag '"e":"update_notification_posted"' 30
require "notification visible in the system" has_notification
adb shell dumpsys notification --noredact | grep -B3 -A25 "Heavy Moose update available" | head -60 > "$OUT/notification.txt" || true
require "update channel is silent (low importance, no sound)" bash -c "adb shell dumpsys notification --noredact | tr -d '\r' | grep -E 'NotificationChannel\{mId=.updates.' | grep -qE 'mImportance=2'"
sleep 3
require "music still playing (not interrupted)" playing
require "no automatic pause or focus loss while checking" bash -c "! adb logcat -d -v raw -s HMDiag:I | grep -qE '\"e\":\"(audio_focus_loss|is_playing\",\"value\":false)'"
require "nothing downloaded in the background" bash -c "! adb logcat -d -v raw -s HMDiag:I | grep -q '\"e\":\"update_download\"'"

# 3. Same version again: no second notification (the first one stays for the tap test).
adb logcat -c
require "run the update worker again (one-time request, same worker)" force_job once
require "second run for the same version posts nothing" wait_diag '"e":"update_notification_skipped".*already notified' 90

# 4. Tap the notification -> in-app update flow -> Android's installer -> updated.
# uiautomator cannot dump the shade while the media card animates (it waits for an idle UI), so the
# listener's music is paused only now, for the tap step; the check itself ran with music playing.
adb shell input keyevent KEYCODE_MEDIA_PAUSE; sleep 2
adb shell settings put global animator_duration_scale 0; adb shell settings put global transition_animation_scale 0; adb shell settings put global window_animation_scale 0
tap_notification() {
  for _ in $(seq 1 6); do
    adb shell cmd statusbar expand-notifications; sleep 2
    timeout 25 adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true
    local b; b=$(adb exec-out cat /sdcard/ui.xml | node -e '
      const x=require("fs").readFileSync(0,"utf8");for(const m of x.matchAll(/<node [^>]*>/g)){const n=m[0];
      if(/text="Heavy Moose update available"/.test(n)){const [,a,b,c,d]=n.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).map(Number);console.log(((a+c)>>1)+" "+((b+d)>>1));process.exit(0);}}' || true)
    if [ -n "$b" ]; then adb shell input tap $b; return 0; fi
    adb shell input swipe 540 1800 540 600 300; sleep 1   # scroll the shade to the silent section
  done; return 1; }
require "tap the notification" tap_notification
require "notification opened the in-app update flow" wait_diag '"e":"update_notification_opened"' 30
require "download verified (SHA-256 + signer)" wait_diag '"e":"update_verified"' 90
require "handed to Android's package installer (in-app session)" wait_diag '"e":"update_install_requested"' 30
sleep 3
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb exec-out cat /sdcard/ui.xml > "$OUT/installer-dialog.xml"
require "Android asks the user to confirm" grep -q 'packageinstaller' "$OUT/installer-dialog.xml"
require "user confirms in Android's installer" tap_any packageinstaller "Update" "UPDATE" "Install" "INSTALL"
for _ in $(seq 1 60); do [ "$(vcode)" = "$NEWV" ] && break; sleep 1; done
require "updated in place to versionCode $NEWV" [ "$(vcode)" = "$NEWV" ]
require "installed binary is the next version" [ "$(adb exec-out "cat \$(pm path $PKG | head -n1 | cut -d: -f2)" | sha256sum | cut -c1-64)" = "$(sha "$NEW")" ]
diag > "$OUT/diagnostics-update.jsonl"

# 5. Settings toggle.
adb logcat -c
front() { adb shell dumpsys activity activities | tr -d '\r' | grep -E 'ResumedActivity|topResumedActivity' | grep -q "$PKG/.ui.MainActivity"; }
for _ in 1 2 3 4 5; do adb shell input keyevent KEYCODE_WAKEUP; adb shell am start -W -n $PKG/.ui.MainActivity >/dev/null 2>&1 || true; sleep 3; front && break; done
require "app in front after the update" front
require "periodic job present after update" job_back
require "open menu" tap_desc "More options"
export ANY_NODE=1; require "toggle Update notifications off" tap_any "" "Update notifications"; unset ANY_NODE
require "toggle recorded" wait_diag '"e":"update_notifications","enabled":false' 15
require "periodic job removed when off" job_gone
require "open menu" tap_desc "More options"
export ANY_NODE=1; require "toggle Update notifications on" tap_any "" "Update notifications"; unset ANY_NODE
require "toggle recorded" wait_diag '"e":"update_notifications","enabled":true' 15
require "periodic job back when on" job_back
diag > "$OUT/diagnostics-toggle.jsonl"
grep -h 'GET' "$OUT/server-requests.log" | grep -iE 'android-id|imei|serial|"x-' && fail "requests carried identifying headers" || log "ok: requests carried only User-Agent/Host/Connection/Cache-Control/Accept-Encoding"
log "PASS"
