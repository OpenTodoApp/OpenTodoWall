#!/usr/bin/env bash
# Runs the installer against an image, as a release has it, then what docs/server.md says: a backup, copies of the data, and
# going back to one. The image is served from a registry of its own, because the installer downloads it.
#   scripts/try-install.sh <image>
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
wall=$work/wall
mkdir "$work/release"
clean() {
  [ ! -f "$wall/compose.yaml" ] || (cd "$wall" && docker compose down -v >/dev/null 2>&1) || true
  docker rm -fv wall-try-registry >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap clean EXIT
fail() { echo "install: $1" >&2; (cd "$wall" && docker compose logs) >&2 || true; exit 1; }

docker run -d --name wall-try-registry -p 127.0.0.1::5000 registry:3.0.0 >/dev/null
registry=localhost:$(docker port wall-try-registry 5000 | sed 's/.*://')
docker tag "$1" "$registry/wall:latest"
for _ in $(seq 20); do docker push -q "$registry/wall:latest" >/dev/null 2>&1 && break; sleep 1; done
docker image rm "$registry/wall:latest" >/dev/null
# A project of its own, so that a Wall installed on this computer stays as it is.
sed -e "s#ghcr.io/opentodoapp/opentodowall:#$registry/wall:#" -e 's/^name: .*/name: wall-try-install/' "$root/compose.yaml" >"$work/release/compose.yaml"

install() { WALL_RELEASES="file://$work/release" WALL_DIR=$wall sh <"$root/scripts/install.sh"; }
link() { sed -n 's/^  \(http:[^ ]*\).*/\1/p' <<<"$1" | head -n 1; }

said=$(install) || fail "$said"
home=$(link "$said")
code=${home#*#code=} home=${home%%/#*}
[ "$code" != "$home" ] && [ -n "$code" ] || fail "no link with the code in: $said"
ask() { curl -sS -o "$work/answer" -w '%{http_code}' -b "$work/cookies" -c "$work/cookies" -H "Origin: $home" -H 'Content-Type: application/json' "$@"; }
status=$(ask "$home/api/v1/setup" -d "{\"code\":\"$code\",\"name\":\"Ada\",\"email\":\"ada@example.com\",\"password\":\"correct horse battery\"}")
[ "$status" = 200 ] || fail "making the account answered $status: $(cat "$work/answer")"
echo "install: starts, and the code of the link makes the account"

said=$(install) || fail "$said"
[ "$(link "$said")" = "$home" ] || fail "an update moved it: $said"
ask "$home/api/v1/status" >/dev/null
grep -q ada@example.com "$work/answer" || fail "the account is gone after an update"
echo "install: the same command updates it, and keeps the data"

cd "$wall"
docker compose exec -T wall /opentodowall backup >/dev/null || fail "no backup"
docker compose cp wall:/data/backups "$work/copy" 2>/dev/null
file=$(basename "$(find "$work/copy" -name 'wall-*.db' | head -n 1)")
[ -n "$file" ] || fail "the copy has no backup"
docker compose stop wall 2>/dev/null
docker run --rm -v wall-try-install_wall:/data alpine:3.23 sh -c \
  "cd /data && rm -f wall.db-wal wall.db-shm && cp backups/$file wall.db && chown 65532:65532 wall.db"
docker compose --progress quiet up -d --wait
status=$(ask "$home/api/v1/signin" -d '{"email":"ada@example.com","password":"correct horse battery"}')
[ "$status" = 200 ] || fail "after going back to a copy, signing in answered $status: $(cat "$work/answer")"
echo "install: a backup is made, copied out and put back"
