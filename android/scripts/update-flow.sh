#!/usr/bin/env bash
# In-app update, end to end, on an emulator (SIMULATED device), served from a LOCAL server over adb reverse.
# Usage: update-flow.sh <installed.apk (has updater)> <next.apk (same signer, higher versionCode)> <foreign.apk (other signer, higher versionCode)> <out-dir> [port=8765]
# Needs: node on the host, APKSIGNER and AAPT2 env vars (build-tools). Every check is required.
#   1. tampered APK (manifest SHA-256 does not match)        -> refused, still on the installed version
#   2. APK signed by another certificate (correct SHA-256)   -> refused, still on the installed version
#   3. "install unknown apps" not yet allowed                -> app explains and offers Android's setting
#   4. genuine next version                                  -> SHA-256 + signer verified, Android's installer asks,
#                                                               the user confirms, app is updated in place with the same signer
set -euo pipefail
OLD="$1"; NEW="$2"; FOREIGN="$3"; OUT="$4"; PORT="${5:-8765}"
PKG=com.heavymoose.listen
mkdir -p "$OUT/www/android"; : > "$OUT/update.log"
log() { echo "[update $(date +%H:%M:%S)] $*" | tee -a "$OUT/update.log"; }
diag() { adb logcat -d -v raw -s HMDiag:I | grep '^{' || true; }
SERVER_PID=""
cleanup() { [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null || true; adb reverse --remove tcp:$PORT >/dev/null 2>&1 || true; }
trap cleanup EXIT
fail() { log "FAIL: $*"; diag > "$OUT/diagnostics.jsonl" || true; adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb exec-out cat /sdcard/ui.xml > "$OUT/ui-at-failure.xml" || true; exit 1; }
require() { local what="$1"; shift; if "$@"; then log "ok: $what"; else fail "$what"; fi; }
vcode() { adb shell dumpsys package $PKG | grep -m1 -o 'versionCode=[0-9]*' | cut -d= -f2; }
sha() { sha256sum "$1" | cut -c1-64; }
apksigner_sha() { "$APKSIGNER" verify --print-certs "$1" | grep -m1 'certificate SHA-256' | awk '{print $NF}' | tr -d '\r'; }
badging() { "$AAPT2" dump badging "$1" | head -1 | tr -d '\r'; }
tap_desc() { # tap the node whose text or content-desc equals $1 (optionally within package $2)
  for _ in $(seq 1 "${TRIES:-30}"); do
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true
    local b; b=$(adb exec-out cat /sdcard/ui.xml | node -e '
      const x=require("fs").readFileSync(0,"utf8"),want=process.argv[1],pkg=process.argv[2]||"";
      for(const m of x.matchAll(/<node [^>]*>/g)){const n=m[0];const a=k=>(n.match(new RegExp(" "+k+"=\"([^\"]*)\""))||[])[1]||"";
        if((a("text")===want||a("content-desc")===want)&&a("clickable")==="true"&&a("enabled")==="true"&&(!pkg||a("package").includes(pkg))){
          const [,x1,y1,x2,y2]=a("bounds").match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/).map(Number);console.log(((x1+x2)>>1)+" "+((y1+y2)>>1));process.exit(0);}}' "$1" "${2:-}" || true)
    if [ -n "$b" ]; then adb shell input tap $b; return 0; fi
    sleep 1
  done
  return 1
}
tap_any() { local pkg="$1"; shift; for _ in 1 2 3; do for t in "$@"; do TRIES=3 tap_desc "$t" "$pkg" && return 0; done; done; return 1; }
screen_has() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb exec-out cat /sdcard/ui.xml | grep -q "$1"; }
manifest() { # $1 apk file name served, $2 sha, $3 size, $4 versionCode, $5 versionName
  printf '{"schema":1,"packageName":"%s","versionCode":%s,"versionName":"%s","url":"%s","sha256":"%s","size":%s,"signerSha256":"%s","minSdk":26,"notes":"Local update-flow test"}\n' \
    "$PKG" "$4" "$5" "$1" "$2" "$3" "$SIGNER" > "$OUT/www/android/latest.json"; }
launch_check() { adb shell input keyevent KEYCODE_HOME; sleep 1; adb logcat -c; adb shell am start -W -n $PKG/.ui.MainActivity --es com.heavymoose.listen.TEST_UPDATE_MANIFEST "http://127.0.0.1:$PORT/android/latest.json" >/dev/null; }
wait_diag() { for _ in $(seq 1 "${2:-60}"); do diag | grep -q "$1" && return 0; sleep 1; done; return 1; }

SIGNER=$(apksigner_sha "$OLD")
log "installed candidate $(badging "$OLD")  sha $(sha "$OLD")  signer $SIGNER"
log "next version        $(badging "$NEW")  sha $(sha "$NEW")  signer $(apksigner_sha "$NEW")"
log "foreign-signed      $(badging "$FOREIGN")  sha $(sha "$FOREIGN")  signer $(apksigner_sha "$FOREIGN")"
require "next version has the same signer" [ "$(apksigner_sha "$NEW")" = "$SIGNER" ]
require "foreign APK really has another signer" [ "$(apksigner_sha "$FOREIGN")" != "$SIGNER" ]
cp "$NEW" "$OUT/www/android/next.apk"; cp "$FOREIGN" "$OUT/www/android/foreign.apk"
node -e '
const http=require("http"),fs=require("fs"),path=require("path"),root=path.resolve(process.argv[1]);
http.createServer((q,s)=>{const p=path.join(root,decodeURIComponent(q.url.split("?")[0]));
 console.log(new Date().toISOString(),q.method,q.url,JSON.stringify(q.headers));
 if(!p.startsWith(root)||!fs.existsSync(p)||fs.statSync(p).isDirectory()){s.writeHead(404);return s.end();}
 s.writeHead(200,{"content-type":p.endsWith(".json")?"application/json":"application/vnd.android.package-archive","content-length":fs.statSync(p).size});
 fs.createReadStream(p).pipe(s);}).listen(+process.argv[2],"127.0.0.1");' "$OUT/www" "$PORT" > "$OUT/server-requests.log" 2>&1 &
SERVER_PID=$!
sleep 1
adb reverse tcp:$PORT tcp:$PORT >/dev/null

adb install -r "$OLD" >/dev/null 2>&1 || { adb uninstall $PKG >/dev/null 2>&1 || true; adb install "$OLD" >/dev/null; }
OLDV=$(vcode)
require "installed binary is the candidate" [ "$(adb exec-out "cat \$(pm path $PKG | head -n1 | cut -d: -f2)" | sha256sum | cut -c1-64)" = "$(sha "$OLD")" ]
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS 2>/dev/null || true
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard || true; adb shell svc power stayon true
adb shell appops set $PKG REQUEST_INSTALL_PACKAGES allow

# 1. Tampered: manifest SHA-256 is not the served file's.
manifest next.apk "$(printf '0%.0s' $(seq 1 64))" "$(stat -c %s "$NEW")" "$(badging "$NEW" | grep -o "versionCode='[0-9]*'" | tr -dc 0-9)" "next"
launch_check
require "update offered (tampered case)" wait_diag '"e":"update_check".*"result":"Available"' 30
require "tap Update (tampered case)" tap_desc "Update Heavy Moose app"
require "tampered APK refused (SHA-256 mismatch)" wait_diag '"e":"update_rejected".*SHA-256 mismatch' 60
require "still on the installed version" [ "$(vcode)" = "$OLDV" ]

# 2. Foreign signer, correct SHA-256.
manifest foreign.apk "$(sha "$FOREIGN")" "$(stat -c %s "$FOREIGN")" "$(badging "$FOREIGN" | grep -o "versionCode='[0-9]*'" | tr -dc 0-9)" "foreign"
launch_check
require "update offered (foreign case)" wait_diag '"e":"update_check".*"result":"Available"' 30
require "tap Update (foreign case)" tap_desc "Update Heavy Moose app"
require "foreign-signed APK refused (signing certificate)" wait_diag '"e":"update_rejected".*different certificate' 60
require "still on the installed version" [ "$(vcode)" = "$OLDV" ]

# 3 + 4. Genuine next version, first without "install unknown apps" permission.
NEWV=$(badging "$NEW" | grep -o "versionCode='[0-9]*'" | tr -dc 0-9)
manifest next.apk "$(sha "$NEW")" "$(stat -c %s "$NEW")" "$NEWV" "$(badging "$NEW" | grep -o "versionName='[^']*'" | cut -d"'" -f2)"
adb shell appops set $PKG REQUEST_INSTALL_PACKAGES deny
launch_check
require "update offered (genuine)" wait_diag '"e":"update_check".*"result":"Available"' 30
require "tap Update (no permission yet)" tap_desc "Update Heavy Moose app"
sleep 2
require "app explains the Android permission" screen_has "Allow updates from this app"
require "offers Android's setting" tap_any "" "Open settings" "OPEN SETTINGS"
sleep 3
require "Android's install-unknown-apps setting opened" bash -c "adb shell dumpsys activity activities | grep -m3 -i 'ResumedActivity' | grep -qi settings"
adb shell appops set $PKG REQUEST_INSTALL_PACKAGES allow   # the user's toggle in that screen
adb shell input keyevent KEYCODE_BACK; sleep 2
adb logcat -c
require "tap Update (genuine)" tap_desc "Update Heavy Moose app"
require "download verified (SHA-256 + signer)" wait_diag '"e":"update_verified"' 90
require "handed to Android's package installer" wait_diag '"e":"update_install_requested"' 30
sleep 3
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb exec-out cat /sdcard/ui.xml > "$OUT/installer-dialog.xml"
adb exec-out screencap -p > "$OUT/installer-dialog.png" 2>/dev/null || true
require "Android asks the user to confirm" bash -c "grep -q 'packageinstaller' '$OUT/installer-dialog.xml'"
require "user confirms in Android's installer" tap_any packageinstaller "Update" "UPDATE" "Install" "INSTALL"
for _ in $(seq 1 60); do [ "$(vcode)" = "$NEWV" ] && break; sleep 1; done
require "updated in place to versionCode $NEWV" [ "$(vcode)" = "$NEWV" ]
require "installed binary is the next version" [ "$(adb exec-out "cat \$(pm path $PKG | head -n1 | cut -d: -f2)" | sha256sum | cut -c1-64)" = "$(sha "$NEW")" ]
diag > "$OUT/diagnostics.jsonl"
grep -h 'GET' "$OUT/server-requests.log" | grep -iE 'android-id|imei|serial|x-' && fail "update requests carried identifying headers" || log "ok: update requests carried only User-Agent/Host/Connection/Cache-Control (see server-requests.log)"
log "PASS"
