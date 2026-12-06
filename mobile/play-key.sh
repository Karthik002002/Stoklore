#!/bin/sh
# Creates the Google Play UPLOAD key (once). Keep the file and its password safe and backed up - outside this
# repo. Play App Signing holds the key users' installs are signed with; this one only proves uploads are yours
# (a lost upload key can be reset through Play support, but it takes days).
set -eu
KS="${PLAY_KEYSTORE:-$HOME/.android/stoklore-upload.jks}"
[ ! -f "$KS" ] || { echo "$KS already exists - not touching it"; exit 1; }
mkdir -p "$(dirname "$KS")"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
"$JAVA_HOME/bin/keytool" -genkeypair -v -keystore "$KS" -alias upload -keyalg RSA -keysize 4096 -validity 10000 \
  -dname "CN=${PLAY_KEY_NAME:-Stoklore}, O=Stoklore, C=IN"
echo
echo "upload key: $KS (alias: upload). Back it up now (password manager + an offline copy)."
"$JAVA_HOME/bin/keytool" -list -v -keystore "$KS" -alias upload | grep -E "SHA256:|Valid"
