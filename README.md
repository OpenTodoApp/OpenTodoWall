<h1 align="center">
  <img src="web/public/icon.svg" width="96" alt="">
  <br>OpenTodo Wall
</h1>

<p align="center"><strong>Everything that belongs together, on one wall.</strong></p>

<p align="center">Pictures, notes, links, colours, drawings and tasks, side by side, on a wall that never ends.<br>
Free, open source, on your own server. Part of the <a href="https://github.com/OpenTodoApp/OpenTodo">OpenTodo</a> family.</p>

<p align="center">
  <a href="https://demo-wall.open-todo.app"><strong>Try the demo</strong></a> ·
  <a href="#run-it"><strong>Run it</strong></a> ·
  <a href="#connect-it"><strong>Connect it</strong></a> ·
  <a href="SECURITY.md"><strong>Security</strong></a> ·
  <a href="https://github.com/OpenTodoApp/OpenTodo"><strong>OpenTodo</strong></a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg"></a>
  <a href="https://github.com/OpenTodoApp/OpenTodoWall/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/OpenTodoApp/OpenTodoWall/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://discord.gg/mmSsuCRduD"><img alt="Discord" src="https://img.shields.io/badge/Discord-join-5865F2?logo=discord&logoColor=white"></a>
  <br>
  <a href="https://github.com/sponsors/pixari"><img alt="Sponsor on GitHub" src="https://img.shields.io/badge/GitHub%20Sponsors-pixari-EA4AAA?logo=githubsponsors&logoColor=white"></a>
  <a href="https://buymeacoffee.com/pixari"><img alt="Buy me a coffee" src="https://img.shields.io/badge/Buy%20me%20a%20coffee-pixari-FFDD00?logo=buymeacoffee&logoColor=black"></a>
</p>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/zoom-dark.webp"><img src="docs/images/zoom-light.webp" alt="A wall for a festival, with paintings, notes, a palette and a sketch in four sections. The view flies into a small wall lying on it, Stage on the pier, which opens and fills the window, and then back out again."></picture>
</p>

<p align="center"><strong>A wall can hold another wall.</strong> Zoom in and you are inside it. Zoom out and you are back.</p>

> [!NOTE]
> **Early work.** There is no release yet: build it from this repository. Importing from Milanote comes next.

## Throw it all on. Tidy up later.

Drop pictures, paste links, double-click to write. When it is a heap, press <kbd>T</kbd> to put it in order, or
<kbd>C</kbd> to sort it by colour. One undo brings the heap back.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/tidy-dark.webp"><img src="docs/images/tidy-light.webp" alt="Twenty pictures in a heap, one over another, glide into neat columns sorted by colour"></picture>

## Look for “blue”

Search by word or by colour, on every wall at once. Take the palette out of any picture, or ask for the ones like it.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/colour-dark.webp"><img src="docs/images/colour-light.webp" alt="Searching for blue: the blue pictures, a palette and a note are listed and stay bright on the wall, and everything else fades"></picture>

## Every version of it, kept

Drag back to any moment, or press play and watch the wall being made. Liked it better last Tuesday? Go back to it. That
can be undone too.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/history-dark.webp"><img src="docs/images/history-light.webp" alt="The history of the festival's wall: from a title and three pictures to four full sections, step by step, with the day of each"></picture>

## A wall on a computer, a page on a phone

Nobody likes pinching around a poster. On a phone the same wall reads from top to bottom, section by section, with boxes
to tick. The wall itself is one tap away.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/phones-dark.webp"><img src="docs/images/phones-light.webp" alt="Three phone screens: the festival's wall as a page, its Poster section with a list to tick, and another wall shown as a wall"></picture>

## Send a link. That is all they need.

To look, to comment or to edit, without an account. See who is here and where they point, follow what they look at, and
talk about a card beside it. A link opens that wall and the walls inside it, nothing else, and you can end it at any time.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/together-dark.webp"><img src="docs/images/together-light.webp" alt="Three people on the festival's wall: the pointers of Grace and Linus with their names, and beside the wall the comments on a palette and on a painting, with an answer"></picture>

Then press <kbd>P</kbd> and the wall is a talk: all of it first, then one section after another. Whoever has the link can
follow from afar.

## Next to the rest of your life

Put tasks from [OpenTodo](https://github.com/OpenTodoApp/OpenTodo) on a wall and tick them in either place. Turn a list
into tasks. Drag in the articles and highlights you kept in [Read](https://github.com/OpenTodoApp/OpenTodoRead), beside
the pictures they go with. Wall also works alone: with nothing connected, none of this shows.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/family-dark.webp"><img src="docs/images/family-light.webp" alt="A wall for a living room: a green and gold fabric, two paintings, a note, three tasks of OpenTodo with one ticked, and an article with its highlight. Beside it, a shelf lists the tasks to drag."></picture>

## And also

- **No network, no problem.** Everything opens and changes offline, and meets your other devices when the network is back.
- **Fast.** 1,000 cards move and zoom smoothly, and [a test](scripts/e2e/speed.mjs) you can run yourself measures it.
- **Claude can use it.** So can other agents, and you from a terminal. They read your walls, and what they add finds its own
  place.
- **From anywhere.** Share to Wall from an Android phone, or right-click a picture, a link or some words in your browser.
- **Yours to take away.** Save a wall as one picture, or as [JSON Canvas](https://jsoncanvas.org) with every picture and
  every wall inside it. Obsidian opens it.
- **Private.** No telemetry, no third-party fonts, no account with us. A link you paste is never fetched.

English and Italian, light and dark.

<details>
<summary><strong>Every key</strong></summary>
<br>

| Key | | Key | |
| --- | --- | --- | --- |
| <kbd>N</kbd> | Note | <kbd>T</kbd> | Tidy up |
| <kbd>L</kbd> | List | <kbd>C</kbd> | Tidy up by colour |
| <kbd>H</kbd> | Headline | <kbd>/</kbd> | Search |
| <kbd>D</kbd> | Draw | <kbd>0</kbd> | The whole wall |
| <kbd>K</kbd> | Task, with OpenTodo connected | <kbd>+</kbd> <kbd>-</kbd> | Zoom |
| <kbd>Enter</kbd> | Write in a card, or open a wall | <kbd>Space</kbd> and drag | Move around |
| <kbd>P</kbd> | Present | <kbd>M</kbd> | Comments |
| <kbd>Esc</kbd> | Let go, then out to the wall around | Arrows | Move what is selected |

With <kbd>Ctrl</kbd> or <kbd>⌘</kbd>: <kbd>Z</kbd> undo, <kbd>D</kbd> duplicate, <kbd>A</kbd> select all. In a note, `# `
makes a heading, `- ` a bullet and `[ ] ` a box.

</details>

## Coming from Milanote?

**You gain** a board with no limit on cards ([Milanote's free plan holds 100](https://help.milanote.com/en/articles/3600885-is-there-a-trial-version-of-the-pro-plan)),
that opens without a network, remembers every step, and stays on your own server.

You also keep what boards are for: a link to share one, comments, and working on it together.

**You would miss,** for now, a way to bring your boards along. It comes next.

## Run it

You need Docker.

```sh
git clone https://github.com/OpenTodoApp/OpenTodoWall && cd OpenTodoWall
docker compose up -d
docker compose logs wall
```

Open http://localhost:8083 and make your account with the code in the log. A server has one owner; everyone else
comes in with a link.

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
encryption cannot be read by a server, so they cannot be shown. Your other OpenTodo apps are then icons at the side of Wall.

**Claude and other agents:** Account › New token gives the command for Claude Code. Any other client: `https://<your
wall>/mcp` (Streamable HTTP) with `Authorization: Bearer <token>`. The [skill](skills/opentodo-wall/SKILL.md) tells an
agent how to use it well.

**Command line:** `go install ./cmd/otw`, then `otw login https://<your wall>`. `otw help` lists the rest.

```console
$ otw add "House by the sea" -section Lamps "Brass, low, three of them"
nm5eKQjwVEPxKnza6JN04t
$ otw show "House by the sea"
House by the sea
wh3_rNdrYghlo842znNf1z  A shade for the lamp  https://example.com/shade

## Lamps
nm5eKQjwVEPxKnza6JN04t  Brass, low, three of them
EWW_Vi32aR07s1X1JEL29G  Paper lantern
```

**Phone:** install the app from the browser, and Wall is in the share menu on Android.

**Browser:** in `chrome://extensions`, turn on Developer mode, choose *Load unpacked* and pick [`extension/`](extension).

## The OpenTodo ecosystem

Four apps you host yourself. Family needs an OpenTodo server; Read and Wall run on their own.

- **[OpenTodo](https://github.com/OpenTodoApp/OpenTodo)**: tasks, notes and a calendar for your day, your home and your team.
- **[OpenTodo Family](https://github.com/OpenTodoApp/OpenTodoFamily)**: chores, shopping and meals for the people you live with, on your OpenTodo.
- **[OpenTodo Read](https://github.com/OpenTodoApp/OpenTodoRead)**: what you follow, and what you keep of it.
- **OpenTodo Wall**: everything that belongs together, side by side.

## Support

Wall is free, with no paid tier, and made by one person. If it holds something you care about:

<p>
  <a href="https://github.com/sponsors/pixari"><img height="32" alt="Sponsor on GitHub" src="https://img.shields.io/badge/Sponsor%20on%20GitHub-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white"></a>
  <a href="https://buymeacoffee.com/pixari"><img height="32" alt="Buy me a coffee" src="https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black"></a>
</p>

A star helps others find it. The [support page](https://open-todo.app/support/) says what it costs to run and where the money goes.

## Build it

A Go server with SQLite, and a React app inside it: one binary, and a board engine written for this. With Go and Node 24,
`make run` serves it on http://localhost:8080, and `make check` runs what CI runs.

[CONTRIBUTING.md](CONTRIBUTING.md) · [AGENTS.md](AGENTS.md) · what it should do is written first, in
[openspec/](openspec/specs) · [report a security problem](SECURITY.md) · [Discord](https://discord.gg/mmSsuCRduD)

## License

[AGPL-3.0](LICENSE). The Inter font is under the [OFL](web/src/assets/fonts/OFL.txt). The pictures on these walls are in the
public domain, from the [Art Institute of Chicago](https://www.artic.edu/open-access): [each by name](internal/server/sample/README.md).
