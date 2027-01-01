# When something does not work

## Starting

**“cannot write to /data”.** The folder of your server that holds the data belongs to someone else. The message has the command
that puts it right. A Docker volume, as in the Compose file, does not have this problem.

**“the database is from a newer version of the app”.** You went back to an older Wall. Update again, or
[go back to a copy](server.md#go-back-to-a-copy) from before the update.

**“OTW_… must …”.** That [setting](server.md#settings) is wrong. The message says what it should look like.

## Signing in

**Where is the code?** `docker compose logs wall | grep code=`. It is new at each start, so the last one counts. Once the account is
made there is none.

**“Open the app at its own address”, or nothing is saved.** With `OTW_PUBLIC_URL` set, changes are accepted only from that address,
`http` or `https` included. Open that one, or correct the setting.

**“Too many attempts”.** Ten in a minute. Wait one.

**A forgotten password.** [Make a new one](server.md#a-forgotten-password).

**Signed out by itself.** A sign-in ends after 90 days without use, and on every other device when you change the password.

## Every day

**It does not open without a network, or cannot be installed.** The browser allows that only over [https](server.md#https), or on
`localhost`.

**Changes from another device come late.** Something in front of the server holds back `/api/v1/news`. See [https](server.md#https).

**A picture does not arrive.** It must be PNG, JPEG, WebP, GIF or AVIF, and one that moves may have 10 MB. In
**Settings → Pictures and files** you see whether the space is full. A proxy may allow less:
[raise its limit](server.md#https).

**“The picture could not be fetched”.** Its site did not give it to the server. Save the picture, then drop it on the wall.

## Connecting OpenTodo or Read

**“This address is on a private network”.** [Allow it](connect.md#an-address-in-your-own-network).

**“The app is not at this address”.** The server has to reach it, not only your browser. `localhost` is Wall's own container: use the
computer's address. Give the address you open the app at, without `/api`.

**“This token can only read”.** Make one in OpenTodo that can write.

**“This account is end-to-end encrypted”.** Then no server can read your tasks. [More](connect.md#opentodo).

**Wall is not among the apps in OpenTodo.** It needs to know its own address: set [`OTW_PUBLIC_URL`](server.md#settings). It then
adds itself.

## Still stuck?

Ask on [Discord](https://discord.gg/mmSsuCRduD) or in the
[discussions](https://github.com/OpenTodoApp/OpenTodo/discussions), or [report a problem](https://github.com/OpenTodoApp/OpenTodoWall/issues/new/choose)
with the version from **Settings › About**. Never paste a token, a password or a link that opens a wall. Is it about security?
[Report it privately](../SECURITY.md).
