# Install on a home server or a hosting platform

Each section says which file from [`deploy/`](../deploy) to use. Have plain Docker? [One command](install.md) is quicker.

**The setup code.** Wall asks for it once, when you make your account. Where a platform does not make one, choose your own, of 12
characters or more, in `OTW_SETUP_CODE`. Leave it empty and a new one is in the log at each start.

**The address.** Left empty, `OTW_PUBLIC_URL` lets any address of the server work. Set it, with `https`, on a server the internet
reaches.

**OpenTodo and Read on the same machine.** Set `OTW_ALLOW_PRIVATE` to `true`, then connect them in Settings with the address of the
machine, such as `http://192.168.1.10:8400`, not `localhost`.

| You have | Use |
| --- | --- |
| A home server | [Unraid](#unraid), [Home Assistant](#home-assistant), [CasaOS and ZimaOS](#casaos-and-zimaos), [Umbrel](#umbrel), [TrueNAS](#truenas), [Synology](#synology), [Runtipi](#runtipi), [Cosmos](#cosmos) |
| A server with a panel | [Portainer](#portainer), [Coolify](#coolify), [Dokploy](#dokploy), [Easypanel](#easypanel), [CapRover](#caprover) |
| A cloud account | [Render](#render), [Railway](#railway), [Fly.io](#flyio), [any host that runs an image](#any-host-that-runs-an-image) |
| Kubernetes or Podman | [Kubernetes](#kubernetes), [Podman](#podman) |
| No Docker | [Linux packages](#linux-packages), [Homebrew](#homebrew), [Windows](#windows), [Uberspace](#uberspace), [the program alone](#without-any-of-these) |

Not in the list, or something is wrong? [Tell us](https://github.com/OpenTodoApp/OpenTodoWall/issues).
[The table](../deploy/README.md) says which were tried, and how.

## Unraid

1. In the terminal of Unraid:
   `wget -P /boot/config/plugins/dockerMan/templates-user https://raw.githubusercontent.com/OpenTodoApp/OpenTodoWall/main/deploy/unraid/opentodowall.xml`
2. **Docker → Add Container**, and choose **opentodowall** under Template.
3. Set a **Setup code**, then **Apply**. Open the Web UI.

## Home Assistant

It runs as an add-on, on Home Assistant OS or Supervised, and has a page of its own, not one in the sidebar.

1. **Settings → Add-ons → Add-on store**, the menu, **Repositories**: add
   `https://github.com/OpenTodoApp/opentodo-homeassistant-addons`. OpenTodo and Read are in it too.
2. Install **OpenTodo Wall**. It is built on your machine, which takes a minute.
3. Under **Configuration** set a **Setup code**, start it, and choose **Open Web UI**.

Home Assistant's own backups include it.

## CasaOS and ZimaOS

1. Copy [`casaos/docker-compose.yml`](../deploy/casaos/docker-compose.yml).
2. **App Store → Custom Install → Import**, and paste it. Write `opentodowall` where it says `$AppID`.
3. Set `OTW_SETUP_CODE`, install, and open it on port 8421.

## Umbrel

It is not in Umbrel's store yet. Until then it needs a community store: a repository with an `umbrel-app-store.yml` and the
folder `deploy/umbrel`. The password that Umbrel shows for the app is the setup code.

## TrueNAS

It is not in the catalogue yet. Use **Apps → Discover → Custom App → Install via YAML** with
[`synology/docker-compose.yml`](../deploy/synology/docker-compose.yml). Put a dataset in the place of `./data`, and
`user: "568:568"`, which is the user *apps*, with write access to it.

## Runtipi

1. **Settings → App Stores → Add App Store**: `https://github.com/OpenTodoApp/opentodo-runtipi`. OpenTodo and Read are in it too.
2. Install **OpenTodo Wall** from it. Runtipi makes the setup code: it is in the settings of the app.

## Synology

1. In File Station make the folder `docker/opentodowall`, and `data` in it.
2. **Container Manager → Project → Create**: that path, and the content of
   [`synology/docker-compose.yml`](../deploy/synology/docker-compose.yml).
3. Set `OTW_SETUP_CODE`. `user` must be the account that owns the folder: `id` over SSH shows its numbers.
4. Open port 8421 of your NAS.

## Portainer

**Settings → App Templates**, and as the URL
`https://raw.githubusercontent.com/OpenTodoApp/OpenTodoWall/main/deploy/portainer/portainer-template.json`. The app is then under
**Templates → Application**. That replaces the list you had: to keep it, use **Stacks** with the
[Compose file for Synology](../deploy/synology/docker-compose.yml), without `user` and with a volume in the place of `./data`.

## Cosmos

**ServApps → Import Compose file** with [`cosmos/cosmos-compose.json`](../deploy/cosmos/cosmos-compose.json). It makes the setup code,
and shows it after the installation.

## Podman

Copy both files of [`deploy/podman`](../deploy/podman) to `/etc/containers/systemd/`, or `~/.config/containers/systemd/` without root.
Set `OTW_SETUP_CODE` in the first one. Then `systemctl daemon-reload` and `systemctl start opentodowall`, with `--user` without
root.

## Dokploy

**Create Service → Compose**, and paste [`dokploy/docker-compose.yml`](../deploy/dokploy/docker-compose.yml). Under **Environment** set
`OTW_SETUP_CODE`. Under **Domains** add one for port 8080, with https, and open that.

## Easypanel

**Service → App**: the image `ghcr.io/opentodoapp/opentodowall:latest`, a volume on `/data`, a domain for port 8080, and
`OTW_SETUP_CODE` under Environment. [`deploy/easypanel`](../deploy/easypanel) is for their list of templates.

## CapRover

**Apps → One-Click Apps → Template**, and paste [`caprover/opentodowall.yml`](../deploy/caprover/opentodowall.yml). Turn on HTTPS for the
app before you make your account. The setup code is shown at the end.

## Kubernetes

```sh
helm install wall oci://ghcr.io/opentodoapp/charts/opentodowall --set env.TZ=Europe/Rome
```

It prints how to read the setup code. The address comes from `ingress.host`.

## Railway

**New → Docker Image**: `ghcr.io/opentodoapp/opentodowall:latest`, a volume on `/data`, a domain for port 8080, and the variables of
[`railway/template.json`](../deploy/railway/template.json).

## Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/OpenTodoApp/OpenTodoWall&path=deploy/render/render.yaml)

It needs a paid instance, because the free ones cannot keep data. Render makes the setup code: it is `OTW_SETUP_CODE` under
**Environment**. To update: **Manual Deploy → Deploy latest reference**.

## Fly.io

```sh
curl -LO https://raw.githubusercontent.com/OpenTodoApp/OpenTodoWall/main/deploy/fly/fly.toml
fly launch --copy-config --no-deploy
fly secrets set OTW_SETUP_CODE=choose-a-long-code
fly deploy --ha=false
```

## Any host that runs an image

On Caliber Node (**Bring your own app**), Floo and others that run a container for you: the image
`ghcr.io/opentodoapp/opentodowall:latest`, port 8080, a volume that stays on `/data`, `/healthz` as the health check, and one copy only.
Set `OTW_SETUP_CODE`, and `OTW_PUBLIC_URL` once you know the address.

## Linux packages

For Debian, Ubuntu, Fedora and their relatives with systemd 247 or later. Take the `.deb` or `.rpm` of your processor from the
[latest release](https://github.com/OpenTodoApp/OpenTodoWall/releases/latest):

```sh
sudo apt install ./opentodowall_*_amd64.deb   # or: sudo dnf install ./opentodowall_*_amd64.rpm
sudo systemctl enable --now opentodowall
sudo journalctl -u opentodowall | grep code=
```

Open port 8080. Settings are in `/etc/opentodowall.env` (then `sudo systemctl restart opentodowall`), data in
`/var/lib/opentodowall`. The service has a user of its own and can write nowhere else. `otw` comes with it. Installing a newer
package updates and restarts it; removing it leaves the data.

## Homebrew

On macOS and Linux, without Docker:

```sh
brew install opentodoapp/tap/opentodo-wall
brew services start opentodo-wall
grep code= "$(brew --prefix)/var/log/opentodo-wall.log"
```

Open http://localhost:8083. It answers only on this computer, and [`otw`](agents.md#command-line) comes with it.

## Windows

With [Scoop](https://scoop.sh), without Docker:

```powershell
scoop bucket add opentodo https://github.com/OpenTodoApp/scoop-bucket
scoop install opentodo-wall
opentodowall
```

Open http://localhost:8080. The code is in the window, and Wall runs while it is open. `otw` comes with it.

## Uberspace

On an Uberspace 8, over SSH:

```sh
mkdir -p ~/wall/data && cd ~/wall
curl -fL -o opentodowall https://github.com/OpenTodoApp/OpenTodoWall/releases/latest/download/opentodowall-linux-amd64
chmod +x opentodowall
uberspace service add wall "$HOME/wall/opentodowall" --workdir "$HOME/wall" \
  --env OTW_DATA_DIR="$HOME/wall/data" --env OTW_ADDR=:8083 --env OTW_PUBLIC_URL="https://$USER.uber.space"
uberspace web backend add / port 8083 --force
journalctl --user -u wall | grep code=
```

`--force` replaces what your address serves now. To update, stop it (`systemctl --user stop wall`), run the `curl` and `chmod`
lines again, and start it.

## Without any of these

[Each release](https://github.com/OpenTodoApp/OpenTodoWall/releases/latest) has the server as one file, for Linux, macOS and Windows:

```sh
curl -fLo opentodowall https://github.com/OpenTodoApp/OpenTodoWall/releases/latest/download/opentodowall-linux-amd64
chmod +x opentodowall
OTW_DATA_DIR=./data ./opentodowall
```

`SHA256SUMS` there checks the download. [The settings](server.md#settings) are the same.

## Coolify

1. In your project choose **+ New → Public Repository**, with `https://github.com/OpenTodoApp/OpenTodoWall` and the branch
   `main`.
2. Choose the build pack **Docker Compose**, and write `/coolify.yaml` as its location.
3. Give the service `wall` your domain, and deploy. Coolify takes care of the certificate and passes the address to Wall.
4. Open the domain. The code is in the application's logs.
