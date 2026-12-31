<h1 align="center">
  <img src="web/public/icon.svg" width="96" alt="">
  <br>OpenTodo Wall
</h1>

<p align="center"><strong>Everything that belongs together, on one wall.</strong></p>

<p align="center">Pictures, notes, links, colours and drawings, side by side.<br>
Free, open source, on your own server. Part of the <a href="https://github.com/OpenTodoApp/OpenTodo">OpenTodo</a> family.</p>

> [!NOTE]
> **Early work.** There is no release yet: build it from this repository. Sharing a wall and importing from Milanote come next.

## What it does

- **Walls inside walls.** Zoom into one to open it.
- **Fast.** 1,000 cards move and zoom smoothly.
- **Works without a network,** and meets your other devices when it is back.
- **Finds** by word or by colour, on every wall.
- **Tidies up** a heap of cards, by place or by colour.
- **Goes back in time:** every change of a wall is kept.
- **Reads as a page** on a phone.
- **Works with your tasks:** tasks from [OpenTodo](https://github.com/OpenTodoApp/OpenTodo) on a wall, ticked in both.
  Articles and highlights from [Read](https://github.com/OpenTodoApp/OpenTodoRead) are one drag away.
- **Works with Claude** and other agents, and from the command line.
- **Takes in** what you share from your phone or right-click in your browser.
- **Yours to take away:** as a picture, or as [JSON Canvas](https://jsoncanvas.org) with every picture.

## Run it

```sh
git clone https://github.com/OpenTodoApp/OpenTodoWall && cd OpenTodoWall
docker compose up -d
docker compose logs wall
```

Open http://localhost:8083 and make your account with the code in the log.

Give it a domain with https (a reverse proxy such as Caddy, or Coolify with [`coolify.yaml`](coolify.yaml)): browsers let
an app open without a network, and be installed, only over https or on localhost.

| Variable | |
| --- | --- |
| `OTW_PUBLIC_URL` | The address people open, such as `https://wall.example.com` |
| `OTW_SETUP_CODE` | Your own code for making the account, 12 characters or more; without it, one is in the log |
| `OTW_BACKUPS` | How many daily copies of the database to keep, 7 without it |
| `OTW_DEMO` | `true` for a public demo: each visitor gets walls of their own to try, deleted after a day |
| `OTW_ALLOW_PRIVATE` | `true` when your OpenTodo or Read is on a private address, such as `http://192.168.1.5` |
| `OTW_DATA_DIR`, `OTW_ADDR` | Where the data is (`/data`) and where the server listens (`:8080`) |

None is required.

**Backups.** Everything is in `/data`. The daily copies of the database are in `/data/backups`, and the pictures in
`/data/pictures`: copy both elsewhere. To go back to one, stop the server, delete `wall.db-wal` and `wall.db-shm`, and
put the copy in place of `wall.db`.

**A forgotten password:** `docker compose exec wall /opentodowall reset-password`.

## Connect it

**OpenTodo and Read:** Account › Connect, with a token made in each of them. Tasks of an OpenTodo account with end-to-end
encryption cannot be read by a server, so they cannot be shown.

**Claude and other agents:** Account › New token gives the command for Claude Code. Any other client: `https://<your
wall>/mcp` (Streamable HTTP) with `Authorization: Bearer <token>`. The [skill](skills/opentodo-wall/SKILL.md) tells an
agent how to use it well.

**Command line:** `go install ./cmd/otw`, then `otw login https://<your wall>` and `otw help`.

**Phone:** install the app from the browser, and Wall is in the share menu on Android.

**Browser:** in `chrome://extensions`, turn on Developer mode, choose *Load unpacked* and pick [`extension/`](extension).

## Build it

[CONTRIBUTING.md](CONTRIBUTING.md) · [AGENTS.md](AGENTS.md) · [SECURITY.md](SECURITY.md)

[AGPL-3.0](LICENSE)
