# Install

You need a computer that stays on, with Docker, and five minutes. Only want to look? [The demo](https://demo-wall.open-todo.app)
gives you walls of your own for a day.

> [!NOTE]
> There is no release yet, so Docker builds Wall from the repository. The first start takes a few minutes.

## 1. Start it

```sh
git clone https://github.com/OpenTodoApp/OpenTodoWall && cd OpenTodoWall
docker compose up -d
```

There is nothing to set first. Is port 8083 taken? Write `WALL_PORT=8093` in a file called `.env` there, and start it again.

## 2. Make your account

Open `http://` and the computer's address with `:8083`, such as `http://192.168.1.10:8083`, or http://localhost:8083 on the
computer itself. It asks for a code that only the server's log has:

```sh
docker compose logs wall | grep code=
```

It is new at each start until the account is made, so the last one counts. No access to the log? Choose your own with
[`OTW_SETUP_CODE`](server.md#settings).

A server is for one person. Others [come in with a link](sharing.md), without an account.

## 3. Give it an address with https

Only over `https`, or on `localhost`, does a browser let Wall open without a network and be installed as an app. Put it behind
a reverse proxy that has a certificate: [how](server.md#https).

## With Coolify

1. In your project choose **+ New → Public Repository**, with `https://github.com/OpenTodoApp/OpenTodoWall` and the branch
   `main`.
2. Choose the build pack **Docker Compose**, and write `/coolify.yaml` as its location.
3. Give the service `wall` your domain, and deploy. Coolify takes care of the certificate and passes the address to Wall.
4. Open the domain. The code is in the application's logs.

## Next

[Learn your way around](using.md), [connect OpenTodo and Read](connect.md), and [copy the backups elsewhere](server.md#backups).
