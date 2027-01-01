#!/bin/bash
# Tests the iPhone app in a simulator with real servers on this Mac: a demo, and one nobody has set up. Needs Xcode, XcodeGen
# and Go; web/dist may be empty. The pictures of the screens go to mobile/ios/build/shots.
#   SIM="iPhone 17" LOOK=dark ONLY=WallUITests/Walks/testDemo scripts/ios.sh
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
pids=()
trap 'kill "${pids[@]}" 2>/dev/null || true; rm -rf "$work"' EXIT
mkdir -p mobile/ios/build web/dist && touch web/dist/.keep
go build -buildvcs=false -o "$work/wall" ./cmd/opentodowall
serve() { # <name> <port> <demo>
  OTW_DATA_DIR="$work/$1" OTW_ADDR="127.0.0.1:$2" OTW_PUBLIC_URL="http://127.0.0.1:$2" OTW_DEMO="$3" "$work/wall" >"$work/$1.log" 2>&1 &
  pids+=($!)
  for _ in $(seq 100); do curl -sf "http://127.0.0.1:$2/healthz" >/dev/null && return; sleep 0.1; done
  cat "$work/$1.log"; exit 1
}
serve demo 18498 true
serve fresh 18499 false
code=$(grep -oE '[A-Z0-9]{4}(-[A-Z0-9]{4})+' "$work/fresh.log" | head -1)
sim=${SIM:-$(xcrun simctl list devices available | sed -n 's/^[[:space:]]*//; s/ (.*//; /^iPhone/p' | head -1)}
echo "simulator: $sim"
# Without the lesson the keyboard gives to a new phone, which covers it.
xcrun simctl boot "$sim" 2>/dev/null || true
xcrun simctl bootstatus "$sim" >/dev/null
xcrun simctl spawn "$sim" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true
xcrun simctl ui "$sim" appearance "${LOOK:-light}"
# The tests ask for light or dark by writing it in this file.
while sleep 0.2; do
  [ -f "$work/turn" ] && xcrun simctl ui "$sim" appearance "$(cat "$work/turn")" && rm -f "$work/turn"
done &
pids+=($!)
(cd mobile/ios && xcodegen generate --quiet)
result=mobile/ios/build/result-${LOOK:-light}.xcresult
rm -rf "$result"
status=0
TEST_RUNNER_WALL_DEMO=http://127.0.0.1:18498 TEST_RUNNER_WALL_FRESH=http://127.0.0.1:18499 TEST_RUNNER_WALL_CODE=$code \
  TEST_RUNNER_WALL_LOOK=${LOOK:-light} TEST_RUNNER_WALL_TURN=$work/turn xcodebuild test -project mobile/ios/Wall.xcodeproj -scheme Wall -configuration Debug \
  -derivedDataPath mobile/ios/build -resultBundlePath "$result" -destination "platform=iOS Simulator,name=$sim" \
  ${ONLY:+-only-testing:$ONLY} >mobile/ios/build/test.log 2>&1 || status=$?
grep -E 'error:|warning: var|Test Case.*(passed|failed)|cards in|\*\* ' mobile/ios/build/test.log | sort -u | head -150 || true
mkdir -p mobile/ios/build/shots
xcrun xcresulttool export attachments --path "$result" --output-path mobile/ios/build/shots || true
exit $status
