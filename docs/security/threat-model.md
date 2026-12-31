# Threat model

What an attacker could try, what stops them, the test that shows it, and what is not defended.

## Someone who can reach the server

| Threat | What stops it | Test |
| --- | --- | --- |
| Reading or changing walls without an account | Every route has a policy; all but health, status, setup, signing in and the app's files need a session | `TestPolicies` |
| Making the account before the owner does | Setup needs the code in the log (about 60 random bits), and works once | `TestAccount` |
| Guessing the password | 10 attempts a minute per address on setup and signing in; argon2id; the same answer, taking as long, for a wrong address | `TestSignInIsLimited` |
| Filling memory | Every body is limited: 64 KB, 4 MB for changes, 40 MB for a picture (written to disk as it arrives) | `TestChangesRefused` |

## A visitor of the public demo (`OTW_DEMO=true`)

| Threat | What stops it | Test |
| --- | --- | --- |
| Seeing or changing what another visitor does | Each has a data folder and a server of their own, found by the secret in their cookie | `TestDemoVisitorsAreApart` |
| Taking the demo over | Its account is made at the start, with a random password nobody knows | `TestDemoNobodyTakesOver` |
| Filling the disk, or using it as storage | 40 visitors at once, 50 MB sent by each in pictures of up to 10 MB, deleted after a day and at each start; what they put there only they can read | `TestDemoIsLimited`, `TestDemoTakesSmallerPictures`, `TestDemoEndsAfterADay` |

| Taking every place, so that nobody else can try it | 3 sandboxes at once from one address (a /64 for IPv6). Someone with many addresses can still fill it, until theirs go unused for 20 minutes | `TestDemoIsNotForOne` |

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
| Telling a site that its link was pasted | Nothing is fetched: the server makes no request at all, and the app only to the server | the content security policy (`connect-src 'self'`) |

## A stolen or shared device

- The cookie is `HttpOnly`, and `Secure` with the `__Host-` prefix over https. A session ends after 90 days without use;
  changing the password ends every other one.
- Signing out deletes the walls and the pictures kept on the device (`scripts/e2e/app.mjs`).

## Not defended

- **Whoever can read the data folder reads everything.** Nothing in it is encrypted; the password and the sessions are
  hashed.
- **Whoever can use an unlocked, signed-in device** reads the walls on it, without a network too.
- **Http.** Without https, the password and the walls cross the network in the clear.
- **The history keeps what was deleted.** A word taken off a wall is still in its history; there is no way yet to delete
  it for good.
- **A full disk.** The owner can fill it; pictures no wall shows any more are not removed yet.
- **Behind a proxy** the limits count by the address the proxy gives (`internal/server/limit.go`), so they trust a proxy
  on a private network. Behind Cloudflare they count by the address it names, and only when the request came from one of
  Cloudflare's own addresses (`TestWhoAsks`).
