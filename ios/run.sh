#!/bin/bash
# Builds the iPhone app and opens it in the simulator.
#   npm run ios            your real account (needs .env.local)
#   npm run ios -- demo    a made-up student: no account, nothing saved
#   npm run ios -- test     every app test, against a pretend server on this Mac
#   npm run ios -- phone   puts it on your own iPhone, with a free Apple ID (lasts 7 days, then run it again)
#   npm run ios -- setup   only prepares the files Xcode needs
set -euo pipefail
cd "$(dirname "$0")/.."
npx vite build -c ios/core/vite.config.ts --logLevel warn
npx vite build -c ios/core/vite.config.ts --mode demo --logLevel warn
npx vite build -c ios/core/studio.config.ts --logLevel warn
npx vite build -c ios/core/room.config.ts --logLevel error
npx vite build -c ios/core/room.config.ts --mode demo --logLevel error
env=.env.local; [ -f "$env" ] || env="$(git worktree list --porcelain | sed -n '1s/^worktree //p')/.env.local"
if [ -f "$env" ]; then
  value() { sed -n "s/^$1=//p" "$env" | tr -d "\"'\r" | head -1; }
  # Only the host: "//" starts a comment in this kind of file.
  { echo "SOMA_SUPABASE_HOST = $(value VITE_SUPABASE_URL | sed -E 's#^https?://##; s#/.*$##')"; echo "SOMA_SUPABASE_KEY = $(value VITE_SUPABASE_ANON_KEY)"; } > ios/Config/Local.xcconfig
else echo "No .env.local, so only the demo will work."; fi
[ "${1:-}" = setup ] && exit 0

if [ "${1:-}" = phone ]; then
  # A free Apple ID signs for 7 days. The team is whichever one Xcode signed in with; it isn't kept in the project.
  team="$(security find-certificate -c "Apple Development" -p | openssl x509 -noout -subject | sed -nE 's#.*OU ?= ?([A-Z0-9]{10}).*#\1#p')"
  [ -n "$team" ] || { echo "Sign in to Xcode with your Apple ID first: Xcode > Settings > Accounts."; exit 1; }
  list="$(mktemp)"; xcrun devicectl list devices --json-output "$list" >/dev/null 2>&1 || true
  id="$(node -e '
    const all = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).result.devices;
    const it = all.find(d => d.hardwareProperties.deviceType === "iPhone" && (d.connectionProperties.transportType || d.connectionProperties.tunnelState === "connected"));
    if (it) console.log(it.hardwareProperties.udid);' "$list")"
  [ -n "$id" ] || { echo "No iPhone found. Plug it in, unlock it, and tap Trust if it asks."; exit 1; }
  build="$HOME/Library/Developer/Xcode/DerivedData/SomaPhone"
  xcodebuild -project ios/Soma.xcodeproj -scheme Soma -configuration Release -destination "id=$id" -derivedDataPath "$build" -allowProvisioningUpdates -allowProvisioningDeviceRegistration -quiet DEVELOPMENT_TEAM="$team" SOMA_APP_ID=app.somastudy.Soma.trial build
  xcrun devicectl device install app --device "$id" "$build"/Build/Products/Release-iphoneos/Soma.app
  echo "Soma is on your iPhone."
  exit 0
fi

phone="${SOMA_PHONE:-iPhone 17 Pro}"
# Not inside the project: macOS tags files on the Desktop, and Apple's signing refuses tagged files.
build="$HOME/Library/Developer/Xcode/DerivedData/SomaApp"
if [ "${1:-}" = test ]; then
  (cd ios/SomaKit && swift test)
  node ios/tests/server.mjs & server=$!; trap 'kill $server' EXIT
  xcodebuild -project ios/Soma.xcodeproj -scheme Soma -destination "platform=iOS Simulator,name=$phone" -derivedDataPath "$build" -quiet test
  exit 0
fi
xcrun simctl boot "$phone" 2>/dev/null || true
open -a Simulator
xcodebuild -project ios/Soma.xcodeproj -scheme Soma -destination "platform=iOS Simulator,name=$phone" -derivedDataPath "$build" -quiet build
xcrun simctl install "$phone" "$build"/Build/Products/Debug-iphonesimulator/Soma.app
if [ "${1:-}" = demo ]; then xcrun simctl launch --terminate-running-process "$phone" app.somastudy.Soma -demo; else xcrun simctl launch --terminate-running-process "$phone" app.somastudy.Soma; fi
