#!/usr/bin/env bash
# Lens Android uygulamasını SDK araçlarıyla doğrudan derler (Gradle ve dış kütüphane yok).
# Gerekenler: ANDROID_HOME, JDK 17+, KS_PASS (imza). KS_PASS yoksa geçici bir anahtarla imzalar (yalnız deneme için).
# LENS_DEV=1: "Lens Test" (ayrı paket, WebView hata ayıklama açık, güncellemeyi emülatör testinin sunucusundan alır)
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
[ -n "$SDK" ] || { echo "ANDROID_HOME yok"; exit 1; }
BT="$SDK/build-tools/$(ls "$SDK/build-tools" | grep -E '^[0-9.]+$' | sort -V | tail -1)"
PLAT="$(ls "$SDK/platforms" | grep -E '^android-[0-9]+$' | sort -t- -k2 -n | tail -1)"
AJ="$SDK/platforms/$PLAT/android.jar"
CODE="${VERSION_CODE:-1}"; NAME="${VERSION_NAME:-1.0}"
echo "$BT · $PLAT"
rm -rf build && mkdir -p build/{gen,classes,dex} build/assets/www
W=build/assets/www
cp ../*.js ../index.html ../styles.css ../oxford.json ../icon-192.png "$W/"
cp -r ../fonts "$W/fonts"
rm -f "$W/sw.js"; sed -i -e '/rel="manifest"/d' "$W/index.html"

RELEASE=https://github.com/mmahsumektiren-stack/lens/releases/download/lens-app/
PKG=io.github.mmahsumektiren.lensapp
RES=res; OUT=lens.apk; EXTRA=()
if [ "${LENS_DEV:-0}" = 1 ]; then
  OUT=lens-test.apk; RELEASE=http://10.0.2.2:8777/; RES=build/res; cp -r res "$RES"
  sed -i -E 's#(name="(app_name|menu_label)">)Lens<#\1Lens Test<#' "$RES/values/strings.xml"
  EXTRA=(--rename-manifest-package "$PKG.test")
fi
mkdir -p "build/gen/${PKG//.//}"
cat > "build/gen/${PKG//.//}/Config.java" <<JAVA
package $PKG;
/** build.sh üretir. */
final class Config {
    static final boolean DEV = ${LENS_DEV:-0} == 1;
    static final int CODE = $CODE;
    static final String NAME = "$NAME";
    static final String RELEASE = "$RELEASE";
    static final String APK = "$OUT";
    private Config() {}
}
JAVA
"$BT/aapt2" compile --dir "$RES" -o build/res.zip
"$BT/aapt2" link -o build/base.apk -I "$AJ" --manifest AndroidManifest.xml build/res.zip -A build/assets --java build/gen \
  --min-sdk-version 29 --target-sdk-version 35 --version-code "$CODE" --version-name "$NAME" "${EXTRA[@]}"
javac -source 8 -target 8 -Xlint:-options -encoding UTF-8 -classpath "$AJ" -d build/classes $(find src build/gen -name '*.java')
"$BT/d8" --release --min-api 29 --lib "$AJ" --output build/dex $(find build/classes -name '*.class')
(cd build/dex && zip -q -u ../base.apk classes.dex)
"$BT/zipalign" -f -p 4 build/base.apk build/aligned.apk
KS="$PWD/lens.jks"; ALIAS=lens
if [ -z "${KS_PASS:-}" ]; then
  export KS_PASS=deneme1; KS="$PWD/build/deneme.jks"
  keytool -genkeypair -keystore "$KS" -storepass "$KS_PASS" -keypass "$KS_PASS" -alias lens -keyalg RSA -validity 30 -dname CN=deneme
fi
"$BT/apksigner" sign --ks "$KS" --ks-pass env:KS_PASS --key-pass env:KS_PASS --ks-key-alias "$ALIAS" --out "build/$OUT" build/aligned.apk
"$BT/apksigner" verify "build/$OUT"
printf '{"code":%s,"name":"%s"}\n' "$CODE" "$NAME" > build/version.json
ls -la "build/$OUT"
