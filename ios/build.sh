#!/bin/sh
# Builds the iOS app into mobile/build/ios/ (next to Android's mobile/build/android/).
#
#   ios/build.sh                     -> mobile/build/ios/Stoklore.app          the iOS Simulator (Mac only)
#   DEVICE=1 TEAM=<id> ios/build.sh  -> mobile/build/ios/device/Stoklore.app   a real iPhone, signed, and
#                                       installed on the iPhone plugged in by USB (if one is)
#   CONFIG=Release ...               a release build instead of Debug
#
# A Simulator build can never run on a phone (different processor, unsigned), and sending a .app file to an
# iPhone only shows a file preview. A phone build needs an Apple ID added in Xcode (Settings > Accounts; a free
# account installs on your own phone for 7 days, the paid program for TestFlight / App Store) and the phone
# connected with Developer Mode on. TEAM is the 10-character Team ID shown there.
set -eu
cd "$(dirname "$0")"
OUT=../mobile/build/ios
CONFIG="${CONFIG:-Debug}"
mkdir -p "$OUT"

if [ "${DEVICE:-}" != 1 ]; then
  xcodebuild -project Stoklore.xcodeproj -scheme Stoklore -configuration "$CONFIG" -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath "$OUT/DerivedData" build CODE_SIGNING_ALLOWED=NO -quiet
  rm -rf "$OUT/Stoklore.app"
  cp -R "$OUT/DerivedData/Build/Products/$CONFIG-iphonesimulator/Stoklore.app" "$OUT/"
  echo "built $(cd "$OUT" && pwd)/Stoklore.app  ($CONFIG, iOS Simulator - this one does not run on a phone)"
  exit 0
fi

[ -n "${TEAM:-}" ] || { echo "DEVICE=1 needs TEAM=<your 10-character Team ID> (Xcode > Settings > Accounts)"; exit 1; }
xcodebuild -project Stoklore.xcodeproj -scheme Stoklore -configuration "$CONFIG" -destination 'generic/platform=iOS' \
  -derivedDataPath "$OUT/DerivedData" -allowProvisioningUpdates DEVELOPMENT_TEAM="$TEAM" CODE_SIGN_STYLE=Automatic build -quiet
mkdir -p "$OUT/device"
rm -rf "$OUT/device/Stoklore.app"
cp -R "$OUT/DerivedData/Build/Products/$CONFIG-iphoneos/Stoklore.app" "$OUT/device/"
echo "built $(cd "$OUT" && pwd)/device/Stoklore.app  ($CONFIG, iPhone, signed for team $TEAM)"

# install on the iPhone that's plugged in (the first one, or PHONE=<identifier from `xcrun devicectl list devices`>)
PHONE="${PHONE:-$(xcrun devicectl list devices 2>/dev/null | awk '/connected/ && !/simulated/ {print $3; exit}')}"
if [ -n "$PHONE" ]; then
  xcrun devicectl device install app --device "$PHONE" "$OUT/device/Stoklore.app" && echo "installed on $PHONE - first time: Settings > General > VPN & Device Management > trust your developer account"
else
  echo "no iPhone connected - plug it in (Developer Mode on) and run again, or open the project in Xcode and press Run"
fi
