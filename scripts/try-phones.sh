#!/usr/bin/env bash
# The phone apps against real servers: one nobody has set up, and a demo. Needs Go, and Swift for the iPhone's engine.
#   scripts/try-phones.sh ios|android          the engines
#   SHOTS=<folder> LOOK=night scripts/try-phones.sh walks     through Android's screens, without a phone
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
pids=()
trap 'kill "${pids[@]}" 2>/dev/null || true; rm -rf "$work"' EXIT
mkdir -p web/dist && touch web/dist/.keep
go build -buildvcs=false -o "$work/wall" ./cmd/opentodowall
port=${PORT:-18497}
serve() { # <name> <port> <demo>
  OTW_DATA_DIR="$work/$1" OTW_ADDR="127.0.0.1:$2" OTW_PUBLIC_URL="http://127.0.0.1:$2" OTW_DEMO="$3" "$work/wall" >"$work/$1.log" 2>&1 &
  pids+=($!)
  for _ in $(seq 100); do curl -sf "http://127.0.0.1:$2/healthz" >/dev/null && return; sleep 0.1; done
  cat "$work/$1.log"; exit 1
}
serve fresh "$port" false
WALL_TEST_CODE=$(grep -oE '[A-Z0-9]{4}(-[A-Z0-9]{4})+' "$work/fresh.log" | head -1)
export WALL_TEST_CODE
fresh="http://127.0.0.1:$port"
case "$1" in
  ios) WALL_TEST_SERVER=$fresh swift test --package-path mobile/ios/WallCore ;;
  android) (cd mobile/android && WALL_TEST_SERVER=$fresh ./gradlew --console=plain :app:testDebugUnitTest --tests '*LiveTest*') ;;
  walks)
    serve demo $((port + 1)) true
    (cd mobile/android && WALL_TEST_FRESH=$fresh WALL_TEST_DEMO="http://127.0.0.1:$((port + 1))" ./gradlew --console=plain :app:testDebugUnitTest --tests "${ONLY:-*WalksTest*}")
    ;;
esac
