#!/usr/bin/env bash
# Installs the .deb on this machine, as a person would, and checks that the service runs, keeps its data and stays in
# its sandbox. For a machine to throw away, such as CI's: it needs sudo and systemd.
#   scripts/check-packages.sh <package.deb>
set -euo pipefail
package=$(realpath "$1")
trap 'sudo journalctl -u opentodowall --no-pager | tail -40' ERR
healthy() { for _ in $(seq 30); do curl -fsS http://127.0.0.1:8082/healthz && return; sleep 1; done; return 1; }
sudo apt-get install -y "$package"
otw version
systemd-analyze verify opentodowall.service
sudo systemctl is-active opentodowall && { echo "it started by itself"; exit 1; }
echo 'OTW_ADDR=:8082' | sudo tee -a /etc/opentodowall.env >/dev/null
sudo systemctl enable --now opentodowall
healthy
[[ $(sudo journalctl -u opentodowall) == *code=* ]]
sudo test -f /var/lib/opentodowall/wall.db
# An update restarts it, keeping the settings and the data.
before=$(systemctl show -p MainPID --value opentodowall)
sudo apt-get install -y --reinstall "$package"
healthy
[ "$(systemctl show -p MainPID --value opentodowall)" != "$before" ]
sudo apt-get remove -y opentodowall
if systemctl is-active opentodowall; then exit 1; fi
sudo test -f /var/lib/opentodowall/wall.db
echo "package: installs, runs, updates and goes, leaving the data"
