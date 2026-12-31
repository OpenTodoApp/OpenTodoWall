# Install

You need a computer that stays on, with [Docker](https://docs.docker.com/get-started/get-docker/). Only want to look?
[The demo](https://demo-wall.open-todo.app) gives you walls of your own for a day.

## 1. Start it

On Linux, macOS, or Windows with WSL:

```sh
curl -fsSL https://github.com/OpenTodoApp/OpenTodoWall/releases/latest/download/install.sh | sh
```

It asks for nothing, and ends with a link. It makes one folder, `opentodowall` in your home, with the Compose file and your settings.
Port 8083 taken? It uses the next free one. The same command [updates](server.md#update) Wall.
[Read it first](../scripts/install.sh), if you like.

**Without the script:**

```sh
mkdir opentodowall && cd opentodowall
curl -fLO https://github.com/OpenTodoApp/OpenTodoWall/releases/latest/download/compose.yaml
docker compose up -d
```

**Or with `docker run`:**

```sh
docker run -d --name wall --restart unless-stopped -p 8083:8080 -v wall:/data ghcr.io/opentodoapp/opentodowall
```

**On Unraid, Home Assistant, CasaOS, Umbrel, TrueNAS, Synology, Coolify and others,** or without Docker: [each has its
steps](platforms.md).

## 2. Make your account

Open the link. The code is already in it. Without the script, open `http://` and the computer's address with `:8083`, such as
`http://192.168.1.10:8083`, or http://localhost:8083 on the computer itself. The code is in the log:

```sh
docker compose logs wall | grep code=   # with docker run: docker logs wall
```

It is new at each start until the account is made, so the last one counts. No access to the log? Choose your own with
[`OTW_SETUP_CODE`](server.md#settings).

A server is for one person. Others [come in with a link](sharing.md), without an account.

## 3. Give it an address with https

Only over `https`, or on `localhost`, does a browser let Wall open without a network and be installed as an app. Put it behind
a reverse proxy that has a certificate: [how](server.md#https).

## Next

[Learn your way around](using.md), [connect OpenTodo and Read](connect.md), and [copy the backups elsewhere](server.md#backups).
