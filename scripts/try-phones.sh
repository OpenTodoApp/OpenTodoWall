#!/usr/bin/env bash
# The phone apps against real servers: one nobody has set up, and a demo. Needs Go, and Swift for the iPhone's engine.
#   scripts/try-phones.sh ios        the engine
#   scripts/try-phones.sh android    the engine, and a walk through every screen without a phone. SHOTS=<folder> keeps pictures,
#                                    LOOK=it-w411dp-h891dp-night-440dpi is another phone, ONLY='*Walks*' some of the tests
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
code() { grep -oE '[A-Z0-9]{4}(-[A-Z0-9]{4})+' "$work/$1.log" | head -1; }
WALL_TEST_CODE=$(code fresh)
export WALL_TEST_CODE
fresh="http://127.0.0.1:$port"
case "$1" in
  ios) WALL_TEST_SERVER=$fresh swift test --package-path mobile/ios/WallCore ;;
  android)
    # Two servers that nobody has set up: one for the engine, one for the screens.
    serve demo $((port + 1)) true
    serve other $((port + 2)) false
    WALL_TEST_CODE2=$(code other)
    export WALL_TEST_CODE2 WALL_TEST_SERVER=$fresh WALL_TEST_FRESH="http://127.0.0.1:$((port + 2))" WALL_TEST_DEMO="http://127.0.0.1:$((port + 1))"
    (cd mobile/android && ./gradlew --console=plain :app:testDebugUnitTest ${ONLY:+--tests "$ONLY"})
    ;;
esac
