#!/usr/bin/env bash
# Prints compose.yaml as a release has it: with the published image instead of a build. WALL_VERSION stays on one version.
set -euo pipefail
file=$(dirname "$0")/../compose.yaml
grep -qx '    build: \.' "$file" || { echo "compose.yaml has no 'build: .' to replace" >&2; exit 1; }
sed -e 's|^    build: \.$|    image: ghcr.io/opentodoapp/opentodowall:${WALL_VERSION:-latest}|' \
  -e 's|, built from this repository||' "$file"
