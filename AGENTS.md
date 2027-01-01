# Working on OpenTodo Wall

Self-hosted walls for pictures, notes, links and drawings, in the OpenTodo family: Go server + SQLite, React app embedded
in the binary. AGPL-3.0. It follows [OpenTodo](https://github.com/OpenTodoApp/OpenTodo) and
[Read](https://github.com/OpenTodoApp/OpenTodoRead) in look, security, pipeline and conventions; when in doubt, do what
they do, and read their code rather than guess.

## The bar

People who try Wall see no reason to stay on Milanote: it is faster, works without a network, and is theirs. Simple
purpose, simple architecture, simple design, simple implementation. If a screen needs a sentence to make sense, fix the
screen instead.

## How it works

- **Everything written is a change**: one field of one thing, with a stamp of the device's hybrid clock and the step it
  belongs to. The latest stamp of a field wins, on every device and on the server, so two devices always end up with the
  same walls. The server keeps every change: that is the history. `internal/server/walls.go`, `internal/store/changes.go`;
  `web/src/data/` (`store.ts` for steps and undo, `sync.ts`, `db.ts` for what the device keeps). What the page could not
  write to its database before it went is left in `localStorage` (`Store.leave`). A device names the last change it saw:
  when the server does not have it, it went back to a backup, and the two exchange everything (`again`).
- **The board is its own engine** (`web/src/board/Board.ts`), outside React. Sections and lines are painted on a canvas;
  cards are elements while few are in sight and painted when many are. `text.ts` breaks lines itself, so that both, a
  nested wall and an exported picture show the same words in the same places. React draws what is around the board.
- **The other apps** (`internal/family`): the server holds their tokens, encrypted, and asks them. A task card is compared
  three ways, card, task and what both said last (`tasks` table); OpenTodo wins when both changed (`internal/server/family.go`).
  OpenTodo keeps the list of the person's apps; Wall puts itself on it and shows the others (`yourapps.go`).
- **Agents and the command line** (`cmd/otw`) use the same tools (`internal/server/tools.go`), at `/mcp` and
  `/api/v1/tools/{name}`. Only routes with `.withToken()` take a token.
- **The phone apps** (`mobile/`, its `README.md`) are native, with the engine written again in Swift and Kotlin. A change to
  how text breaks, sizes, tidying, the page, finding or merging in `web/src` changes `mobile/contract/wall.json`
  (`web/src/contract.test.ts`) and both engines.
- **Sending in** ends at `/add` (`web/src/AddTo.tsx`), from the phone's share menu (`sw.js`) and `extension/`; nothing is
  added before the person presses Add.
- **Bringing things over** (`web/src/bring/`): files (`files.ts`) and Milanote's boards (`milanote.ts`, read by
  `extension/milanote.js` and handed over after the `#` of `/add`) become a `Plan`, and `put` writes a plan in one step.
  Another app is another function that returns a `Plan`.
- **Guests** (`internal/server/guests.go`) come with a link to one wall, under `/api/v1/g/{link}/`, with a policy of their
  own, `guests(role)`. What a link reaches is worked out for each request; what goes out of sight is forgotten by the
  guest's device (`things`, `keepOnly`). In the app they get the same screens with another `API` (`web/src/api.ts`).
- **Who is here** (`web/src/people.ts`) is only in memory, told over the same stream as the news. Presenting is
  `web/src/Present.tsx`.
- **Pictures** are files named by the hash of their content; the device makes a heavy one light
  (`light` in `web/src/data/pictures.ts`) and makes the small version. `internal/server/room.go` has the limits, which hold for
  every way in. Other files are kept beside
  them and served by `internal/server/files.go`, which decides what a browser may show.

## Non-negotiables

1. **Specs before behaviour.** A change starts as an OpenSpec change under `openspec/changes/<name>/` and is archived into
   `openspec/specs/` in the pull request that finishes it. `make specs` validates them.
2. **Everything goes through `store.edit()`** in the app and `POST /api/v1/changes` on the server. One thing a person does
   is one `edit`, so that one undo takes it back.
3. **Fields are only added**, never renamed, removed or given another meaning: devices that were offline still send the
   old ones. Add them on both sides (`schema` in `walls.go`, `model.ts`).
4. **Every route has a policy.** `s.handle(pattern, policy, handler)`: `signedIn`, `guests(role)`, or `public("reason")`
   only when a spec says so. A new kind or field says in `index.allow` what a guest may do with it.
5. **No request to anyone the owner did not choose.** The app talks only to its server; the server only to the OpenTodo and
   Read connected in Account, for a picture the person adds by its address, and for a link whose
   picture they ask for, always through `internal/outbound`. No
   telemetry, no third-party fonts or previews, no required variable.
6. **One server, one owner.** No accounts for others: guests come with a link.
7. **It stays fast.** 1,000 cards move and zoom without a hitch on a phone: `make speed`.
8. **Keep it small.** A dependency needs an AGPL-compatible licence and no network calls of its own; the pull request
   names it and its size. The app has two: `react` and `react-dom`.

## On every change

- `make check` is what CI runs. `make image` builds and starts the image read-only.
- Migrations in `internal/store` are only added after the last one on main (`scripts/check-migrations.sh`, in CI).
- A change to signing in, route policies, what a device keeps or what is shown from a change updates
  `docs/security/threat-model.md` in the same pull request.
- Time in request logic comes from `Server.Now`, never `time.Now()`.
- Colours, sizes and shadows are the tokens at the top of `web/src/index.css`, in light and dark.
- Text people read is in `web/src/i18n.ts`, in English and Italian.
- A change a person sees: look at it at 390 and 1280 px, in light and dark (`SHOTS=<folder> make app` takes shots), and
  attach them to the pull request.
- Changelog: a line under "Unreleased" in `CHANGELOG.md`, written for the people who use or run it.
- Pull request titles follow Conventional Commits (`feat(board): snap to a grid`).
