# Threat model

What an attacker could try, what stops them, the test that shows it, and what is not defended.

## Someone who can reach the server

| Threat | What stops it | Test |
| --- | --- | --- |
| Reading or changing walls without an account | Every route has a policy; all but health, status, setup, signing in and the app's files need a session | `TestPolicies` |
| Making the account before the owner does | Setup needs the code in the log (about 60 random bits), and works once. A link carries it after the `#`, which no server or proxy sees, and the app takes it out of the address | `TestAccount` |
| Guessing the password | 10 attempts a minute per address on setup, signing in, and changing the password or the address; argon2id; the same answer, taking as long, for a wrong address | `TestSignInIsLimited` |
| Filling memory | Every body is limited: 64 KB, 4 MB for changes, 10 MB for a picture and 200 MB for a file (written to disk as they arrive) | `TestChangesRefused` |

## A visitor of the public demo (`OTW_DEMO=true`)

| Threat | What stops it | Test |
| --- | --- | --- |
| Seeing or changing what another visitor does | Each has a data folder and a server of their own, found by the secret in their cookie | `TestDemoVisitorsAreApart` |
| Taking the demo over | Its account is made at the start, with a random password nobody knows | `TestDemoNobodyTakesOver` |
| Filling the disk, or using it as storage | 40 visitors at once, 50 MB sent by each in pictures and files of up to 10 MB, deleted after a day and at each start; what they put there only they can read | `TestDemoIsLimited`, `TestDemoTakesSmallPictures`, `TestDemoEndsAfterADay` |
| Taking every place, so that nobody else can try it | 3 sandboxes at once from one address (a /64 for IPv6). Someone with many addresses can still fill it, until theirs go unused for 20 minutes | `TestDemoIsNotForOne` |

## Someone with a link to a wall

| Threat | What stops it | Test |
| --- | --- | --- |
| Guessing a link | Its secret is 256 random bits; the address holds it after `#`, so it is not in the logs of servers and proxies | `TestGuestSeesOneWall` |
| Reading other walls | A guest's routes are their own, and only the cookie of that link counts there. What the link reaches is worked out for each request, for changes, pictures and who is here. What waits beside a wall is never sent. Where the owner keeps originals, whoever sees a picture may download its original, with what the camera wrote in it; a picture made light has none of that | `TestGuestSeesOneWall`, `TestWhoIsHere` |
| Making a way to another wall | A guest cannot point a card at what the link does not reach, move a card there, or bring back what the owner deleted | `TestGuestEdits` |
| Doing more than the link allows | The role is checked on every change; tasks, and deleting the shared wall, are the owner's | `TestGuestEdits`, `TestComments` |
| Passing for the owner | The server marks each comment of a guest. Beside a cursor is only the name they gave | `TestComments` |
| Going on after the link ended | It is looked up for each request, and open pages are told at once. What a guest copied before is theirs | `TestLinkEnds`, `scripts/e2e/guests.mjs` |
| Filling the disk | 1 GB of pictures and files for each link, and 100 MB of changes | `TestGuestEdits` |
| Keeping the server busy | 200 windows that hear the news for each link, 50 of them seen; what a link reaches is worked out once for each change | `TestACrowdThroughOneLink` |

## A website the owner visits

| Threat | What stops it | Test |
| --- | --- | --- |
| Changing walls with the owner's cookie | A request that changes something needs the app's own `Origin`; the cookie is `SameSite=Lax` | `TestOtherSitesCannotWrite` |
| Showing the app in a frame | `frame-ancestors 'none'` | `TestApp` |

## Something pasted or dropped on a wall

| Threat | What stops it | Test |
| --- | --- | --- |
| Running a script from a note, a name or a link | The app writes text as text, never as HTML; a link opens only when it is http or https; the content security policy allows no inline script and nobody else's | `TestApp` for the policy |
| A file that is not a picture, served as a page | The kind comes from the first bytes, five kinds are allowed (no SVG), with `nosniff` | `TestPictures` |
| Telling a site that its link was pasted | A pasted link is not fetched. Only when the owner presses **Show its picture** does the server ask the page, once, saying nothing but the app's name; the browser never does, and neither do guests | the content security policy (`connect-src 'self'`), `TestFetchPage` |

## The other apps, and addresses

| Threat | What stops it | Test |
| --- | --- | --- |
| A file served as a page of Wall, to act as the owner | The kind comes from the first bytes. PDF, MP4, WebM, MP3, M4A, WAV and Ogg are shown; every other file, HTML and SVG too, is `application/octet-stream`, `attachment` and `nosniff` | `TestFiles` |
| Making the server read the network it is in (SSRF) | It asks only the two addresses the owner connects, and for a picture or a file the owner adds by its address, or a link whose picture they ask for. The address is checked when connecting to it, after DNS: private ones are refused unless `OTW_ALLOW_PRIVATE=true`, those of cloud metadata always. Of a page only its title and the address of its picture are shown, of any other answer that is not a picture nothing | `internal/outbound` tests, `TestFetchPicture`, `TestFetchPage` |
| Taking the tokens of OpenTodo and Read | They never go to the browser, are encrypted in the database with a key kept in a file beside it, and are not sent on a redirect to another site | `internal/outbound` and `internal/server/family_test.go` |
| A harmful address on OpenTodo's list of apps | Only http and https addresses become links, on the server's side; a link followed says nothing of where it came from | `TestYourApps` |
| Using the demo to reach others | Connecting apps, tokens and pictures by address are refused there | `TestDemoRefusesConnections` |

## Agents, tokens and sending in

| Threat | What stops it | Test |
| --- | --- | --- |
| A stolen token | It opens only the tools and `/mcp`: not the account, other tokens or the connected apps. It is kept hashed, shown once, and deleted in Settings | `TestTokens` |
| The key of a phone app, taken from the phone | It lists the names of the walls and adds to them: it reads no card, changes none and removes none. It is kept hashed, ends with the sign-out, with a new password, or when deleted in Settings, and only the newest 20 work. In the demo it is the secret of the visitor's cookie, and ends with the sandbox | `TestPhoneKeys`, `TestPhoneInTheDemo` |
| A phone sending what is not a picture, or not what it says | The kind comes from the first bytes, the name is the hash of the content, and only files that a card of the same sending names are kept | `TestPhoneRefuses` |
| An agent told what to do by words on a wall | Guests who may edit or comment write on the wall too; what an agent removes is a step in the history and can be taken back. The skill says to treat what it reads as data | not testable here |
| A website adding things to a wall | `/add` only shows what would be added; nothing happens before the person presses Add | `scripts/e2e/family.mjs` |
| A website sending a whole board in the address of `/add` | The same: Wall says how many cards and pictures there are and waits for Add. The words are read as text, at most 40 MB of them; pictures are fetched by the server through `internal/outbound`, as any other address the owner adds | `web/src/bring/bring.test.ts`, `scripts/e2e/bring.mjs` |
| The board in an address staying in the browser's history or reaching a server | It is after the `#`, which browsers send to nobody, and the app takes it out of the address at once | `scripts/e2e/bring.mjs` |
| A zip that unpacks to more than it says | Reading stops at 64 MB for a file and 5,000 files; it happens on the device of the person who dropped it | `web/src/bring/unzip.ts` |
| The browser extension reading pages | It asks for no site's permission and holds no token: it opens `/add` with the address or words that were pressed. On a Milanote board it runs `read` (`extension/milanote.js`) in that page when pressed, and hands the board to the person's Wall only | `extension/manifest.json` |

## A stolen or shared device

- The cookie is `HttpOnly`, and `Secure` with the `__Host-` prefix over https. A session ends after 90 days without use;
  changing the password ends every other one.
- Signing out deletes the walls and the pictures kept on the device (`scripts/e2e/app.mjs`), and what a page that was
  closed left in `localStorage` (`web/src/data/data.test.ts`).

- The phone apps keep the sign-in and the key that only adds in the phone's own store (the keychain, for this phone only; the
  Android keystore), and the walls, the previews of the widgets and what waits to be sent in folders other apps cannot read. None
  of it is in a backup, and signing out deletes it all.
- The app asks only the server the person entered, never follows it to another address, and takes http only on a local network
  (`ServerAddress`, held to `mobile/contract/wall.json`). Words are taken from a recording only on the phone.
- A photo loses where it was taken before it is sent, and its original too; one it cannot be taken out of is not kept as
  it was. A widget on a locked phone can show a wall: it is there because the person put it there.

## Not defended

- **Whoever can read the data folder reads everything.** The walls are not encrypted; the password, sessions
  and tokens are hashed, and the key to the other apps' tokens is in the same folder.
  A link's secret is there as it is, so that the owner can copy it again; a backup holds it too.
- **Whoever gets a link can use it,** as whoever it was meant for. Someone who may edit can empty the wall (the history
  brings it back) and tick or rename its tasks, also in OpenTodo.
- **Whoever can use an unlocked, signed-in device** reads the walls on it, without a network too.
- **Http.** Without https, the password and the walls cross the network in the clear.
- **The history keeps what was deleted.** A word taken off a wall is still in its history; there is no way yet to delete
  it for good.
- **A full disk.** Pictures and files stop at the space the owner chose, 10 GB at first (`TestNoRoom`), which may be more than the
  disk has; pictures no wall shows any more are not removed yet.
- **Behind a proxy** the limits count by the address the proxy gives (`internal/server/limit.go`), so they trust a proxy
  on a private network. Behind Cloudflare they count by the address it names, and only when the request came from one of
  Cloudflare's own addresses (`TestWhoAsks`).
