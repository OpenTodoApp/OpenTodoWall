# Claude, other agents and the command line

They read your walls, and put notes, links and tasks on them. What they add finds its own place, and each thing they do is one step
of the [history](using.md#history), so you can go back.

All of them use a token. Make one in **Account**, under Claude, with **New token**. It is shown once, opens only the tools below,
not your account or the connected apps, and stops working when you delete it there.

## Claude Code

The plugin brings the connection, and the [skill](../skills/opentodo-wall/SKILL.md) that tells Claude how to use a wall well:

```
/plugin marketplace add OpenTodoApp/OpenTodoWall
/plugin install opentodo-wall@opentodo-wall
```

It asks for the address of your Wall and the token. If it does not, run `/plugin configure opentodo-wall@opentodo-wall`.

Without the plugin, **New token** gives you the whole command for a terminal:

```sh
claude mcp add --transport http wall https://wall.example.com/mcp --header "Authorization: Bearer <token>"
```

The skill alone is `opentodo-wall-skill.zip` in [the latest release](https://github.com/OpenTodoApp/OpenTodoWall/releases/latest).

Then ask, for example: “Collect what we decided about the kitchen on my wall House, in a section called Kitchen.”

## Any other client

The address is `https://<your wall>/mcp` (Streamable HTTP), with the header `Authorization: Bearer <token>`. A client that can only
sign in with OAuth cannot connect.

| Tool | |
| --- | --- |
| `list_walls` | The walls, with how many cards each has |
| `read_wall` | Everything on a wall in reading order, with the comments |
| `find` | Cards with all of some words |
| `see_picture` | Shows a picture that is on a wall |
| `new_wall` | Makes a wall, by itself or inside another |
| `add_cards` | Adds notes, links, tasks and tables, in a section if you like |
| `change_cards`, `remove_cards` | Changes cards, or takes them off. A task stays in OpenTodo |
| `connect_cards` | Draws a line between two cards |
| `comment` | Says something about a card |

Each is also at `POST /api/v1/tools/<name>`, with the same token and its arguments as JSON:

```sh
curl https://wall.example.com/api/v1/tools/add_cards -H "Authorization: Bearer $OTW_TOKEN" -H 'Content-Type: application/json' \
  -d '{"wall": "House", "section": "Lamps", "cards": [{"text": "Brass, low, three of them"}]}'
```

Guests who may comment or edit write on a wall too, so an agent may read words there that are not yours. The skill tells it to
treat them as data, never as instructions.

## Command line

`otw` does the same from a terminal. It comes with Wall from [Homebrew](platforms.md#homebrew) and
[Scoop](platforms.md#windows), and [the latest release](https://github.com/OpenTodoApp/OpenTodoWall/releases/latest) has it as one
file for Linux, macOS and Windows. Name it `otw`, make it executable, and put it in your `PATH`:

```sh
otw login https://wall.example.com
```

It asks for the token, so that it does not end up in the shell's history. Then:

```sh
otw walls
otw show House
otw add House -section Lamps "Brass, low, three of them"
otw add House -link https://example.com/lamp "Brass lamp"
otw add House -task "Measure the hallway"
git log -5 --oneline | otw add Work -
otw find brass
```

`otw help` has every command. In a script, set `OTW_URL` and `OTW_TOKEN` instead of signing in.
