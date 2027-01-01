#!/usr/bin/env bash
# Says true when a release tag has another iPhone app than the release before it, false when it is the same one: a new build
# of the same app would only ask people to update for nothing. Without an earlier release it says true.
#   scripts/release/ios-changed.sh v0.2.0
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
git rev-parse -q --verify "$1^{commit}" >/dev/null || { echo "no such tag: $1" >&2; exit 1; }
last=$(git describe --tags --abbrev=0 --match 'v[0-9]*' --exclude '*-rc.*' "$1^" 2>/dev/null) || { echo true; exit; }
git diff --quiet "$last" "$1" -- mobile/ios mobile/fonts ':(exclude,glob)mobile/**/*.md' && echo false || echo true
