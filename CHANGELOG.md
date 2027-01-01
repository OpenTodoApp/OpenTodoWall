# Changelog

What changed for the people who use or run OpenTodo Wall. Versions follow [Semantic Versioning](https://semver.org);
until 1.0, a new 0.x may need a step, and it is written here.

## Unreleased

- **Free up space:** pictures and files that only deleted cards still show can go for good, from **Settings → Pictures and
  files**. You see each one and how much room it gives back first, and nothing added in the last seven days goes.

## 0.2.0 - 2027-01-01

Update as you installed, and the walls stay as they are. There is one thing to look at: your server now has limits for pictures
and files, which you can raise in **Settings → Pictures and files**. Keep a
[backup](https://github.com/OpenTodoApp/OpenTodoWall/blob/main/docs/server.md#backups) if you may want to go back, because 0.1.0
does not open the data of 0.2.0.

### New

- **Heavy photos are made light:** a photo of a camera becomes about 1 MB on your device before it is sent, and stays sharp on a
  large screen. Your server no longer fills up with originals. To keep those too, to download, choose **The original too** in
  **Settings → Pictures and files**.
- **Limits for your server,** in the same place, with the space in use: 10 GB for all pictures and files, 50 MB for one file
  (it was 200), both yours to change. A picture may have 10 MB (it was 40), which only one that moves, such as a GIF, can reach.
  **What is on your server already stays as it is,** also when it is over these limits. If you have more than 10 GB there, or
  add files of more than 50 MB, raise the limits after you update.
- **Unsorted:** a tray beside each wall, for what has no place yet. Write, paste or drop things in it and drag them on the wall
  later, or drag cards off the wall into it. Press the tray at the top, or <kbd>U</kbd>.
- **Your own templates:** save any wall as a template from the menu of its symbol. New walls begin from it, and **All walls**
  shows them under the others.
- **Links with their picture:** press **Show its picture** on a link, and your server brings the name and the picture of the
  page. Nothing is asked before you press it.
- **A symbol and a colour for each wall:** press the symbol beside its name. Pinning, duplicating and deleting are there too, and
  not at the side any more.
- **Columns:** sections that keep their cards one under the other. Drag a card in and the others make room; a note that
  grows moves those under it, and you can draw over them. Columns from Milanote stay columns.
- **Bold, italic, struck-through words and links** in notes, with <kbd>⌘B</kbd>, <kbd>⌘I</kbd>, <kbd>⌘⇧X</kbd> and
  <kbd>⌘K</kbd> or the bar over the note. Paste an address on a word to link it. What you copy from a page, and what comes
  from Milanote and Markdown, keeps its look.
- **Pictures up close:** press <kbd>Space</kbd> to see one as large as the window, and go through the others with the
  arrows. Crop a picture on the wall, without losing the rest of it. Write a caption under it.
- **Copy, cut and paste cards** between walls and tabs, with their lines, sections and the walls inside them; in another app
  they are text. Drop cards on a wall to move them there, or choose it by its name (**Move to a wall**).
- **A menu where the pointer is:** the right button, or a finger that stays, on a card or on the wall.
- **Lines** have colours, dashes, and an arrow at one end, at both or at none. Obsidian reads and writes them too.
- **Arrange:** line cards up, give them the same room, put them in front or behind (<kbd>]</kbd> and <kbd>[</kbd>), and lock
  one so that it stays: a background, a floor plan.
- **A better pen:** six colours, three widths, a highlighter and an eraser (<kbd>E</kbd>); with <kbd>Shift</kbd> the line is
  straight. What you drew stays selected when you are done, and you can press the cards a drawing goes around.
- **All walls** (<kbd>W</kbd>): every wall as it is now, the last one worked on first. Pin the ones you want at the top,
  duplicate or delete them from there. Opened again, Wall goes on where you left it.
- **One field for everything** (<kbd>⌘K</kbd> or <kbd>/</kbd>): go to a wall by its name, do anything the app does, or find a
  card.
- **PDF and Markdown:** share a wall as a PDF with words that can be found and links that open, or as its words with the
  pictures beside them.
- **Settings** have a page of their own, as in OpenTodo and Read: change your name, address and password, choose the language,
  and light or dark for each device. <kbd>?</kbd> shows every key.

### Better

- **A new look,** in every screen: each tool has its name under it, all the walls show large covers, and who signs in finds a
  wall of paintings. On a phone **More** has what was missing: tables, headlines, columns and sections.
- **Every button says its name** and its key as soon as the mouse rests on it. **Tidy up** has a broom: it looked like a wall.
- Cards come and go softly, and a wall goes on for a moment after your finger. All of it is still if your device asks for
  less motion.
- Drag a card to the edge of the window and the wall moves on. Cards glide to their places.
- **Packages for Debian, Ubuntu and Fedora,** with a service, and a button that deploys to Render.
- **Safari and Firefox:** every change is now tried in the engines of both. Pictures can be added in a private window of
  Safari, and a pinch on a Mac's trackpad zooms the wall there instead of the page.
- **Very large walls:** a wall of 10,000 cards is there in about 2 seconds the first time a device opens it, and moving a
  card on it is smooth. Before, it took from 14 to 24 seconds.
- **Without a mouse, and with a screen reader:** <kbd>Tab</kbd> goes from card to card and each is said, with what it is
  connected to; <kbd>Shift</kbd> <kbd>F10</kbd> goes to what can be done with it, and <kbd>Esc</kbd> then <kbd>Tab</kbd> leave
  the wall. Any wall can be read as a page on a computer too: find it with <kbd>/</kbd>.

### Fixed

- With less motion asked for, a card goes back where it was when you undo a move.
- **Presenting** shows the wall in the middle from the start, also when the list of the walls was open.
- A note, a table or a section begun while a wall is shown as a page can be written at once. In a narrow window it came
  without its text field.
- **Dokploy's template** works on the address Dokploy gives it, which has no https until you turn it on.
- **Links you share** have a limit for words too, 100 MB, so that nobody can fill your server with them.
- **Nothing you write gets lost:** closing the page in the middle of a note keeps it. When two people write in one note at
  the same time, both stay. On a device without room left, changes go straight to the server.
- **A slow or silent server** no longer keeps Wall from opening: after a moment it opens with what is on the device.
- **Undoing a duplicate** takes the copy away; before, a card duplicated stayed.
- **After going back to a backup** the server gets back from your devices what the copy did not have.
- **A task ticked right after it was written** on a wall stays ticked; the tick was taken back before.
- **On a phone** a wall read as a page no longer jumps while you scroll, which could make a tap miss its box.
- **On a phone** the note you write stays above the keyboard, and iOS no longer zooms into it.
- **Home Assistant:** the add-on installs the latest fixes of its system packages when it is built.

## 0.1.0 - 2026-12-31

- **Your wall.** Notes, lists, headlines, pictures, colours, links, drawings, sections and walls inside walls, on a
  board that moves smoothly with 1,000 cards on it. Zoom into a wall to open it.
- **Without a network too.** Everything opens and changes offline, and meets your other devices when the network is back.
- **Find** by word or by colour, on every wall. **Tidy up** puts a heap in order, and one undo puts it back.
- **History:** drag back to any moment of a wall, and go back to it.
- **On a phone** a wall reads as a page, or as the wall itself.
- **A public demo** (`OTW_DEMO=true`): each visitor tries walls of their own, deleted after a day.
- **Tasks from OpenTodo:** put them on a wall, tick them in either place, turn a list into tasks, or write a new one on
  the wall. When OpenTodo cannot be reached they show as last seen.
- **Your other apps** are icons at the side: OpenTodo, Family and Read, a press away. Wall adds itself to the list in
  OpenTodo, and leaves it when you disconnect.
- **A welcome** the first time you open Wall, with ways to support it. It is shown once; they stay in About.
- **About:** the guide, where to report a problem, and how to support Wall.
- **Articles and highlights from Read,** next to the wall, to drag onto it.
- **Claude and other agents** read and write walls with a token from Account (MCP); `otw` does the same from a terminal.
- **Send things in:** share to Wall from an Android phone, or right-click a picture, a link or some words with the browser
  extension.
- **Share a wall with a link:** to look, to comment or to edit, without an account. It reaches that wall and the walls in
  it, nothing else, and you can end it at any time.
- **Work on it together:** see who is here and where they point, follow what someone looks at, and talk about a card
  beside it.
- **Present:** a wall becomes a talk, one section after another, and whoever is on it can follow from afar.
- `OTW_ALLOW_PRIVATE=true` lets Wall reach an OpenTodo or Read on a private address.
- **Tables:** write them on the wall, or paste cells from a spreadsheet. Milanote tables come as tables, CSV files open as one.
- **Bring your Milanote boards:** press the browser extension on a board, and it comes whole: places, columns, colours,
  pictures, lines and the boards inside it.
- **Open what you have:** drop a canvas from Obsidian, a page of Markdown or a zip of them on a wall.
- **Begin from a template:** moodboard, brief, storyboard, brainstorm, project plan or decision. Or duplicate a wall of your
  own, with the walls inside it.
- **Files on the wall:** PDFs, films, recordings and anything else, up to 200 MB each. Films and recordings play over the wall.
- **Yours to take away:** a wall as a picture, or with everything in it as JSON Canvas, which Obsidian opens.
- **Installed with one command,** which says where to open it with the code already filled in; the same command updates it. Files
  for Unraid, Home Assistant, CasaOS, Umbrel, Runtipi, Synology, Coolify, Kubernetes and others are in [deploy](deploy/README.md),
  and programs for Linux, macOS and Windows with each release.
- **A plugin for Claude,** with the connection and how to use a wall well.
- **Guides** for installing, using, sharing, connecting and running Wall, in [docs](docs/README.md).
