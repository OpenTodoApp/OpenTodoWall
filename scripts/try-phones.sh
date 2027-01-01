#!/usr/bin/env bash
# The engines of the phone apps against a real server that nobody has set up yet. Needs Go, and Swift for the iPhone's.
#   scripts/try-phones.sh ios|android
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
mkdir -p web/dist && touch web/dist/.keep
go build -buildvcs=false -o "$work/wall" ./cmd/opentodowall
port=${PORT:-18497}
OTW_DATA_DIR="$work/data" OTW_ADDR="127.0.0.1:$port" OTW_PUBLIC_URL="http://127.0.0.1:$port" "$work/wall" >"$work/log" 2>&1 &
server=$!
trap 'kill $server 2>/dev/null; rm -rf "$work"' EXIT
for _ in $(seq 50); do curl -sf "http://127.0.0.1:$port/healthz" >/dev/null && break; sleep 0.1; done
code=$(grep -oE '[A-Z0-9]{4}(-[A-Z0-9]{4})+' "$work/log" | head -1)
export WALL_TEST_SERVER="http://127.0.0.1:$port" WALL_TEST_CODE="$code"
case "$1" in
  ios) swift test --package-path mobile/ios/WallCore ;;
  android) (cd mobile/android && ./gradlew --console=plain :app:testDebugUnitTest --tests '*LiveTest*') ;;
esac
