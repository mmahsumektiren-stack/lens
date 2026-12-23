#!/usr/bin/env bash
# APK'yı açık emülatöre kurar ve uçtan uca testleri çalıştırır.
#   bash app-android/tests/run_emu.sh <apk> [senaryo …]
# Paket adı: LENS_PKG (varsayılan: test paketi). Çıktılar: app-android/tests/out/
set -euo pipefail
[ $# -ge 1 ] && [ -f "$1" ] || { echo "kullanım: $0 <apk> [senaryo …]"; exit 2; }
APK="$(realpath "$1")"; shift
HERE="$(cd "$(dirname "$0")" && pwd)"
export LENS_PKG="${LENS_PKG:-io.github.mmahsumektiren.lensapp.test}"
export PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8

python3 -c 'import websocket' 2>/dev/null \
  || python3 -m pip install -q websocket-client \
  || python3 -m pip install -q --user --break-system-packages websocket-client

adb wait-for-device
for _ in $(seq 90); do [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ] && break; sleep 2; done
adb uninstall "$LENS_PKG" >/dev/null 2>&1 || true
adb install -r -g -t "$APK"
rm -rf "$HERE/out"
exec python3 "$HERE/test_app.py" "$@"
