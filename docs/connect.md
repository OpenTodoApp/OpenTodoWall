# OpenTodo and Read

Wall works alone. Connected to [OpenTodo](https://github.com/OpenTodoApp/OpenTodo) and
[Read](https://github.com/OpenTodoApp/OpenTodoRead), it also has your tasks and what you keep, next to the pictures and notes
they belong with. Connect either, or both.

## OpenTodo

1. In OpenTodo, open **Settings › Integrations › API tokens** and make a token that can write.
2. In Wall, open **Settings › OpenTodo**.
3. Give the address of your OpenTodo, such as `https://todo.example.com`, and the token, and press **Connect**.
4. Choose where **New tasks go to**: the inbox, or a project.

Now you can:

- **Put a task on a wall.** Open **Tasks and articles** at the top, and drag one over.
- **Tick it in either place.** What changes on the wall reaches OpenTodo at once; what changes in OpenTodo is on the wall within
  about a minute. If both changed the same thing, OpenTodo's counts.
- **Write a new one** with <kbd>K</kbd>. It is made in OpenTodo too.
- **Turn a list into tasks:** select it and press **Make tasks**.

Taking a card off a wall leaves its task in OpenTodo. When OpenTodo does not answer, the cards show what was last seen, and what
you change is sent when it is back.

**With end-to-end encryption** turned on in OpenTodo, no server can read your tasks, so Wall cannot either: connecting is
refused.

## Read

1. In Read, open **Settings › Connected apps** and make a token.
2. In Wall, open **Settings › OpenTodo Read**, give its address and the token, and press **Connect**.

What you keep in Read is then in **Tasks and articles**. Drag an article over and it is a link. Drag a highlight, and it is a
note with its words and the title of its article.

## Your other apps, a press away

Once OpenTodo is connected, your other apps are icons at the side of Wall, and Wall puts itself on the list OpenTodo keeps, so
that [OpenTodo and the others can show it too](https://github.com/OpenTodoApp/OpenTodo/blob/main/docs/your-apps.md). It does so
only when it knows its own address: set [`OTW_PUBLIC_URL`](server.md#settings).

OpenTodo Family needs no connection of its own. It is there as soon as it is on OpenTodo's list.

## Disconnect

**Settings**, the app, **Disconnect**. Wall forgets the token and leaves the list. Delete the token in the other app as well. The cards on your
walls stay.

## An address in your own network

Is your OpenTodo or Read at an address such as `http://192.168.1.10:8080`? Wall refuses those until you allow them with
`OTW_ALLOW_PRIVATE=true` in `.env`. `localhost` is Wall's own container: use the computer's address.

The tokens stay on Wall's server, encrypted, and never reach the browser. [More on that](security/threat-model.md).
