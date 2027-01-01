# Running the server

One container, one folder of data, no other service. It contacts nobody except the OpenTodo and Read you connect, and the
address of a picture you add from the web.

## Settings

None is required. Write them in a file called `.env` beside `compose.yaml`, then `docker compose up -d`. Those marked * are not in
the Compose file: add them under `environment` there.

| Variable | Default | |
| --- | --- | --- |
| `OTW_PUBLIC_URL` | any address it is reached at | The address people open, such as `https://wall.example.com`. Once set, changes from any other are refused |
| `OTW_ALLOW_PRIVATE` | `false` | `true` when your OpenTodo or Read is at a private address, such as `http://192.168.1.10` |
| `WALL_PORT` | `8083` | The port on your computer |
| `WALL_VERSION` | `latest` | A version to stay on, such as `0.1` or `0.1.0` |
| `TZ` | `UTC` | The time zone of the container |
| `OTW_SETUP_CODE` * | a new one in the log | Your own code for making the account, 12 characters or more |
| `OTW_BACKUPS` * | `7` | How many daily copies of the database to keep, 0 to 365 |
| `OTW_DEMO` * | `false` | `true` for a public demo: nobody owns it, and each visitor gets walls of their own for a day |
| `OTW_DATA_DIR` * | `/data` | Where the data is |
| `OTW_ADDR` * | `:8080` | Where it listens, inside the container |

With a wrong setting the server does not start, and the log names it.

## https

Without `https` the password and the walls cross the network in the clear, and the browser does not let Wall open offline or be
installed. With [Caddy](https://caddyserver.com):

```
wall.example.com { reverse_proxy 192.168.1.10:8083 }
```

Then set `OTW_PUBLIC_URL=https://wall.example.com`. With another proxy:

- Pass on the `Host`, `X-Forwarded-For` and `X-Forwarded-Proto` headers.
- Allow bodies as large as the largest file in **Settings → Pictures and files**: 50 MB, or up to 200 if you choose so. In
  nginx: `client_max_body_size 200m;`. Cloudflare takes 100 MB on its free plan. The app says so when a file did not arrive.
- Do not hold back `/api/v1/news` and `/api/v1/g/…/news`. They stay open, and bring changes from other devices.

## Backups

Every day, while it runs, the server copies its database into `/data/backups` and keeps the newest seven. The pictures are in
`/data/pictures`, as files that never change; those you remove with **Free up space** in the settings are missing when you go back to an older
copy of the database. Copy both elsewhere, for example every night:

```sh
docker compose exec wall /opentodowall backup   # a copy as of now
docker compose cp wall:/data/backups ./wall-backup/
docker compose cp wall:/data/pictures ./wall-backup/
```

Whoever has a backup can read every wall in it, and use the links in it that you have not ended. Keep it somewhere safe.

### Go back to a copy

Stop the server, put the copy in place of `wall.db`, and delete `wall.db-wal` and `wall.db-shm`, which belong to the old one:

```sh
docker compose stop wall
docker run --rm -v opentodowall_wall:/data alpine sh -c \
  'cd /data && rm -f wall.db-wal wall.db-shm && cp backups/wall-2026-12-31.db wall.db && chown 65532:65532 wall.db'
docker compose start wall
```

Each device that opens Wall after that gives the server what it has and the copy has not. A copy is therefore for a server that
lost its data; to take back something that was done on a wall, use its [history](using.md).

`docker volume ls` shows the name of the volume, if you changed the one of the Compose file. Devices that were
signed in may have to sign in again.

On a new server put `pictures` back too, owned by user 65532. The tokens of OpenTodo and Read are not in the copies: connect them
again.

## Update

Run [the installer](install.md#1-start-it) again, or in the folder of the Compose file:

```sh
docker compose pull && docker compose up -d
```

`WALL_VERSION=0.1` in `.env` stays on version 0.1 with its corrections. Without it you get the latest.

[What changed](../CHANGELOG.md) is written for each version. The database is brought up to date at the start. An older version
does not open a newer database, so make a [backup](#backups) first if you may want to go back.

## A forgotten password

```sh
docker compose exec wall /opentodowall reset-password
```

It prints your email address and a new password, and signs out every device.

## Stop using it

[Save your walls](using.md#take-it-away), disconnect OpenTodo and Read in Settings, then `docker compose down`. With `-v` it also
deletes all the data, for good.
