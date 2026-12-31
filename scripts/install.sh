#!/bin/sh
# Installs OpenTodo Wall with Docker, or updates it, and says where to open it. It writes one folder, asks for nothing, and
# needs no root of its own. Linux, macOS, and Windows with WSL.
#   curl -fsSL https://github.com/OpenTodoApp/OpenTodoWall/releases/latest/download/install.sh | sh
# To choose for yourself, before `sh`: WALL_DIR=/srv/wall WALL_PORT=8090
set -eu
# In a function, so that a download cut in half does nothing.
main() {
  releases=${WALL_RELEASES:-https://github.com/OpenTodoApp/OpenTodoWall/releases/latest/download}
  dir=${WALL_DIR:-$HOME/opentodowall}

  command -v docker >/dev/null || stop "Wall runs with Docker, which is not here yet: https://docs.docker.com/get-started/get-docker/"
  docker compose version >/dev/null 2>&1 || stop "Docker is here without Compose: https://docs.docker.com/compose/install/"
  docker info >/dev/null 2>&1 || stop "Docker does not answer. Is it running, and may you use it? On Linux, try again with: | sudo sh"

  mkdir -p "$dir"
  cd "$dir"
  if [ -f compose.yaml ]; then
    say "Updating the Wall in $dir"
  else
    say "Installing OpenTodo Wall in $dir"
    curl -fsSL -o compose.yaml.new "$releases/compose.yaml" || stop "Could not download $releases/compose.yaml"
    mv compose.yaml.new compose.yaml
    port=${WALL_PORT:-8083}
    if [ -z "${WALL_PORT:-}" ]; then
      while taken "$port" && [ "$port" -lt 8183 ]; do port=$((port + 1)); done
    fi
    # What is already in .env stays.
    grep -qs '^WALL_PORT=' .env || echo "WALL_PORT=$port" >>.env
  fi
  # From here the port is the one in .env, also when an update runs with another in the environment.
  unset WALL_PORT
  say "Downloading"
  docker compose --progress quiet pull || stop "Could not download the image"
  docker compose --progress quiet up -d --wait --wait-timeout 90 || stop "It did not start. Its log: cd $dir && docker compose logs"

  port=$(docker compose port wall 8080 | sed 's/.*://')
  code=
  # Once the account is made, the code in the log opens nothing.
  if curl -fsS --noproxy '*' "http://127.0.0.1:$port/api/v1/status" | grep -q '"setup":true'; then
    code=$(docker compose logs --no-log-prefix wall 2>/dev/null | sed -n 's/.* code=\([^ ]*\).*/\1/p' | tail -n 1)
  fi
  end=${code:+/#code=$code}
  say ""
  if [ -n "$code" ]; then say "Wall is ready. Make your account at:"; else say "Wall is up to date:"; fi
  say "  http://localhost:$port$end"
  here=$(address)
  [ -z "$here" ] || say "  http://$here:$port$end   from another device at home"
  say ""
  say "Its settings are in $dir. To update, run the same command again."
}
say() { printf '%s\n' "$1"; }
stop() {
  say "$1" >&2
  exit 1
}
# Something answers there: curl gives 7 only when nothing does.
taken() {
  answer=0
  curl -s -o /dev/null --noproxy '*' --max-time 2 "http://127.0.0.1:$1" || answer=$?
  [ "$answer" != 7 ]
}
address() {
  # Under WSL this would be the address of the virtual machine.
  ! grep -qi microsoft /proc/version 2>/dev/null || return 0
  if command -v ip >/dev/null; then
    ip -4 route get 192.0.2.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p'
  elif command -v hostname >/dev/null && hostname -I >/dev/null 2>&1; then
    hostname -I | cut -d " " -f 1
  elif command -v ipconfig >/dev/null; then
    ipconfig getifaddr en0 2>/dev/null || true
  fi
}
main "$@"
