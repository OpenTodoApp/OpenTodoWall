#!/usr/bin/env bash
# Writes what each of the project's own stores gets for a version, one folder per repository of OpenTodoApp:
# Homebrew, Scoop, Runtipi, Home Assistant and Unraid. It downloads and pushes nothing (publish-stores.sh does).
#   scripts/release/stores.sh <version> <SHA256SUMS> <output folder>
set -euo pipefail
version=$1 sums=$2 out=$3
root=$(cd "$(dirname "$0")/../.." && pwd)
base=https://github.com/OpenTodoApp/OpenTodoWall/releases/download/v$version
note="Made by scripts/release/stores.sh in https://github.com/OpenTodoApp/OpenTodoWall: do not edit by hand."
sum() { awk -v f="$1" '$2 == f || $2 == "*" f {print $1; n++} END {exit n != 1}' "$sums" || { echo "SHA256SUMS has no $1" >&2; exit 1; }; }

mkdir -p "$out"/{homebrew-tap/Formula,scoop-bucket/bucket,opentodo-runtipi/apps,opentodo-homeassistant-addons,opentodo-unraid/templates}

# Homebrew: the server as a service (brew services), and otw.
platform() {
  local server cli
  server=$(sum "opentodowall-$1") cli=$(sum "otw-$1")
  cat <<RB
      url "$base/opentodowall-$1"
      sha256 "$server"
      resource "otw" do
        url "$base/otw-$1"
        sha256 "$cli"
      end
RB
}
darwin_arm=$(platform darwin-arm64) darwin_intel=$(platform darwin-amd64)
linux_arm=$(platform linux-arm64) linux_intel=$(platform linux-amd64)
cat >"$out/homebrew-tap/Formula/opentodo-wall.rb" <<RB
# $note
class OpentodoWall < Formula
  desc "Self-hosted walls for pictures, notes, links and tasks"
  homepage "https://wall.open-todo.app"
  version "$version"
  license "AGPL-3.0-only"

  on_macos do
    on_arm do
$darwin_arm
    end
    on_intel do
$darwin_intel
    end
  end

  on_linux do
    on_arm do
$linux_arm
    end
    on_intel do
$linux_intel
    end
  end

  def install
    bin.install Dir["opentodowall-*"].first => "opentodowall"
    resource("otw").stage { bin.install Dir["otw-*"].first => "otw" }
    chmod 0555, [bin/"opentodowall", bin/"otw"]
  end

  def caveats
    <<~EOS
      Start it with: brew services start opentodo-wall
      Then open http://localhost:8083 and make your account with the code in the log:
        grep code= #{var}/log/opentodo-wall.log
    EOS
  end

  service do
    run opt_bin/"opentodowall"
    environment_variables OTW_DATA_DIR: var/"opentodo-wall", OTW_ADDR: "127.0.0.1:8083"
    keep_alive true
    log_path var/"log/opentodo-wall.log"
    error_log_path var/"log/opentodo-wall.log"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/opentodowall version")
    assert_match version.to_s, shell_output("#{bin}/otw version")
  end
end
RB

# Scoop: both programs on Windows.
windows() {
  jq -n --arg base "$base" --arg a "$1" --arg s "$(sum "opentodowall-windows-$1.exe")" --arg c "$(sum "otw-windows-$1.exe")" \
    '{url: ["\($base)/opentodowall-windows-\($a).exe#/opentodowall.exe", "\($base)/otw-windows-\($a).exe#/otw.exe"], hash: [$s, $c]}'
}
x64=$(windows amd64) arm=$(windows arm64)
jq -n --arg note "$note" --arg v "$version" --argjson x64 "$x64" --argjson arm "$arm" \
  '{"##": $note, version: $v, description: "Self-hosted walls for pictures, notes, links and tasks",
    homepage: "https://wall.open-todo.app", license: "AGPL-3.0-only", architecture: {"64bit": $x64, arm64: $arm},
    bin: ["opentodowall.exe", "otw.exe"], persist: "data", env_set: {OTW_DATA_DIR: "$dir\\data"}}' \
  >"$out/scoop-bucket/bucket/opentodo-wall.json"

mkdir -p "$out/opentodo-runtipi/apps/opentodowall" && cp -R "$root/deploy/runtipi/." "$out/opentodo-runtipi/apps/opentodowall/"
cp -R "$root/deploy/homeassistant/opentodowall" "$out/opentodo-homeassistant-addons/"
cp "$root/deploy/unraid/opentodowall.xml" "$out/opentodo-unraid/templates/"
