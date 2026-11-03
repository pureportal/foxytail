#!/bin/sh
set -eu
: "${ANDROID_KEYSTORE_BASE64:?Set ANDROID_KEYSTORE_BASE64}"
: "${ANDROID_STORE_PASSWORD:?Set ANDROID_STORE_PASSWORD}"
: "${ANDROID_KEY_ALIAS:?Set ANDROID_KEY_ALIAS}"
: "${ANDROID_KEY_PASSWORD:?Set ANDROID_KEY_PASSWORD}"
: "${ANDROID_HOME:?Set ANDROID_HOME}"
: "${RUNNER_TEMP:?Set RUNNER_TEMP}"
umask 077
ANDROID_KEYSTORE="$RUNNER_TEMP/foxytail-release.jks"
export ANDROID_KEYSTORE
trap 'rm -f "$ANDROID_KEYSTORE"' EXIT HUP INT TERM
printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 -d > "$ANDROID_KEYSTORE"
chmod +x apps/android/android/gradlew
apps/android/android/gradlew -p apps/android/android lintPhoneRelease lintTvRelease assemblePhoneRelease assembleTvRelease
verifier="$ANDROID_HOME/build-tools/37.0.0/apksigner"
test -x "$verifier"
for variant in phone tv; do
    artifact="apps/android/android/app/build/outputs/apk/$variant/release/app-$variant-release.apk"
    test -f "$artifact"
    "$verifier" verify "$artifact"
done
