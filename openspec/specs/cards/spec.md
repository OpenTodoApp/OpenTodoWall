# cards Specification

## Purpose
What can be on a wall, and what can be done with it.

## Requirements

### Requirement: What a wall holds

A wall SHALL hold notes, lists with boxes to tick, headlines, pictures, colours taken from pictures, links, drawings, sections, other walls, and lines between them.

#### Scenario: Drop pictures

- **WHEN** the person drops, pastes or picks pictures
- **THEN** they appear at once, before they reach the server

#### Scenario: Paste a link

- **WHEN** the person pastes an address
- **THEN** a card with its name and site appears, and no request is made to that site

### Requirement: A link that shows its page

The owner SHALL be able to have a link show the name and the picture its page gives of itself. Only the server SHALL ask the page, once, when the owner says so; the picture SHALL then be kept as any other. A name the owner wrote SHALL stay, and the cards under one that grows SHALL make room. The demo and guests SHALL NOT be offered it.

#### Scenario: Show its picture

- **WHEN** the owner selects a link and presses **Show its picture**
- **THEN** the card has the picture over the page's name, and one undo takes both back

#### Scenario: Nothing to show

- **WHEN** the page does not answer, or gives neither
- **THEN** the card stays as it was, and the app says so

### Requirement: A new card finds its place

A card added without pointing at a place SHALL go to the free place nearest to the middle of the window, and the window SHALL move to show it.

#### Scenario: A full wall

- **WHEN** the middle is covered by cards
- **THEN** the new card lies on none of them

### Requirement: Beside the wall

Each wall SHALL have a place beside it for what has no place on it yet. Words, links, pictures and files SHALL go there when they are written, pasted or dropped there, and cards when they are dragged there or put aside; sections and walls SHALL stay on the wall. A card that waits SHALL go on the wall where it is dragged, or to a free place when it is pressed, as the same card, with its lines and comments. Each of these SHALL be one step. What waits SHALL be found by searching, and SHALL NOT be in an export, a presentation or a copy of the wall, nor be sent to guests.

#### Scenario: Drag it on the wall

- **WHEN** the owner drags a card that waits onto the wall
- **THEN** it lies where it was let go, and one undo puts it back

#### Scenario: A guest's device

- **WHEN** the owner puts aside a card that a guest sees
- **THEN** it goes from the guest's wall and from their device

### Requirement: Writing

`# ` SHALL make a heading, `- ` a bullet and `[ ] ` a box, and Enter SHALL go on with the list. A new note left empty SHALL leave no trace.

#### Scenario: Tick

- **WHEN** the person presses a box
- **THEN** the line is struck through, on every device

### Requirement: Marks in words

In a note `**words**` SHALL be bold, `*words*` italic, `~~words~~` struck through, and `[words](address)` a link; addresses on their own SHALL be links. Marks that enclose nothing, or stand in a word, SHALL be shown as written, as SHALL a mark after a backslash. Keys and a bar over the note SHALL write them, and the browser's undo take them back. An address pasted on selected words SHALL become their link, and words copied from a page SHALL keep these looks. The wall, the page, the canvas and an exported picture SHALL show the same. A link SHALL only lead to `http`, `https` or `mailto`.

#### Scenario: Bold

- **WHEN** the person selects a word and presses ⌘B
- **THEN** it is bold once the note is closed, and pressing it again takes the mark away

#### Scenario: Not a mark

- **WHEN** a note says `2 * 3 * 4` or `snake_case_name`
- **THEN** it is shown so

### Requirement: Sections move together

What lies in a section SHALL move with it.

#### Scenario: Drag a section

- **WHEN** the person drags a section by its name
- **THEN** the cards in it keep their places in it

### Requirement: Columns

A section MAY be a column: its cards SHALL stand one under the other, as wide as it, and it SHALL be as tall as they need. A card dropped, written or pasted in it SHALL take the place it is dropped at, or the one after the card selected, and the others SHALL make room while it is held over them. Growing, shrinking, moving or deleting a card SHALL move those under it, in the same step. A section SHALL become a column and a column a section, with its cards. A drawing over a column SHALL stay where it was drawn, and move only with the column.

#### Scenario: Another order

- **WHEN** the person drags a card between two cards of a column
- **THEN** the cards under it move down, and one undo puts all of them back

#### Scenario: From column to column

- **WHEN** the person drags a card from a column to another
- **THEN** the first closes the gap, and the second makes room

#### Scenario: A note gets longer

- **WHEN** the person writes another line in a card of a column
- **THEN** the cards under it move down while they write

### Requirement: Heavy pictures

A picture longer than 2560 pixels, or heavier than 2 MB, SHALL be made light on the device before it is sent: at most 2560 pixels on its longest side, see-through where it was. The wall SHALL show one of 640 pixels, and the light one where it is shown larger. A picture that moves SHALL stay as it is, up to 10 MB. Where the owner keeps originals, the file as it was SHALL be kept beside the light one, up to the largest file, and be what is downloaded; a guest's SHALL NOT.

#### Scenario: A photo of a camera

- **WHEN** the person adds a photo of 60 MB
- **THEN** it is on the wall, sharp when seen large, and the server keeps a few MB at most

#### Scenario: A light picture

- **WHEN** the person adds a picture of 1 MB and 1600 pixels
- **THEN** it is kept as it is, to the byte

#### Scenario: A heavy GIF

- **WHEN** the person adds a GIF of more than 10 MB
- **THEN** the app says that it is too heavy, and it is not sent

#### Scenario: The original

- **WHEN** the owner keeps originals, adds a heavy photo and presses Download
- **THEN** they get the very file they added

### Requirement: Pictures up close

A picture SHALL be cropped on the wall, with the whole of it around the frame, and the file SHALL stay whole: cropping again shows all of it. A picture MAY have words under it, which its card grows for. Pressing the space bar, or twice on a picture, SHALL show it as large as the window, in the part that was kept, with the other pictures of the wall one step away in reading order.

#### Scenario: Crop

- **WHEN** the person moves a corner of the frame and presses Done
- **THEN** the card shows only that part, where it was on the wall, on every device

#### Scenario: One after another

- **WHEN** a picture is shown large and the person presses the right arrow, or swipes
- **THEN** the next one is shown, and closing it leaves that one selected on the wall

### Requirement: Copying and moving

Cards chosen SHALL be copied or cut and pasted on the same wall, another one, or another tab, with the lines between them, what is in their sections and the walls inside them, in the places they have to one another. What is cut and pasted SHALL be the same cards, with their history and comments. For any other app they SHALL be words. Cards SHALL also move to another wall when they are dropped on its card, or when it is chosen by its name. A wall SHALL never go in itself or in one it holds.

What is copied SHALL name cards of this Wall and nothing else, so that a page cannot write cards through the clipboard.

#### Scenario: To another wall

- **WHEN** the person copies two notes with a line between them, opens another wall and pastes
- **THEN** two new notes are there with their line, and one undo takes them away

#### Scenario: Dropped on a wall

- **WHEN** the person drags a card over the card of a wall and lets go
- **THEN** that wall shows that it takes it, the card goes there under what it holds, and one undo brings it back

### Requirement: The menu where the pointer is

The secondary button of a mouse, or a finger that stays, SHALL open a menu with what can be done there: with the cards selected, with the card under it, which is then selected, or with the wall. What is added from it SHALL go where it was asked for. It SHALL hold only what can be done now, with its key, and every thing in it SHALL also be found elsewhere.

#### Scenario: A note right there

- **WHEN** the person asks for the menu on the empty wall and chooses "Note"
- **THEN** the note is written at that place, or beside it when there is no room

#### Scenario: On a phone

- **WHEN** a finger stays on a card for half a second
- **THEN** the card is selected and its menu opens; a finger that moves drags the wall as before

### Requirement: Arranging

Cards chosen SHALL be lined up by an edge or their middles, or spread with the same room between them; a section takes along what is in it. Cards SHALL be put in front of the others or behind them. A locked card SHALL stay where and as it is: it is not moved, resized, written, tidied or deleted, and dragging over it is as dragging over the wall. A press SHALL select it, to unlock it. A section that is moved takes its locked cards along.

#### Scenario: The same room

- **WHEN** three pictures are chosen and the person presses "Same room across"
- **THEN** the outer two stay and the middle one stands halfway between their edges, and one undo puts it back

#### Scenario: A background

- **WHEN** a picture is put behind and locked, and the person drags over it
- **THEN** the cards on it are selected, and the picture stays

### Requirement: Drawing

A drawing SHALL be made with one of six colours and three widths, or with a highlighter that leaves what is under it readable, and its colour SHALL be changed later. The eraser SHALL take away whole lines it passes over, all that one movement touched in one step. A drawing SHALL be pressed on its lines only, so that what it goes around can be reached. Once a pen was used, a finger SHALL move the wall while drawing.

#### Scenario: A circle around a note

- **WHEN** the person draws a circle around a note and then presses the note
- **THEN** the note is selected, not the circle

### Requirement: Tidy up

Tidying SHALL put the chosen cards, or the whole wall, in columns where none lies on another, in reading order or by colour, and keep each card in its section.

#### Scenario: Undo

- **WHEN** the person undoes it
- **THEN** every card is back where it was

### Requirement: Lines

A line between two cards SHALL have a name, one of the colours of the pens, be whole or dashed, and have an arrow at its end, at both or at none; it SHALL be turned the other way. It SHALL look the same on the wall, in a small wall, in a picture and on a copy. JSON Canvas SHALL carry its colour and arrows both ways.

#### Scenario: A weak tie

- **WHEN** the person selects a line, makes it red and dashed and takes its arrows away
- **THEN** it is so on every device, and each step is undone on its own

### Requirement: Undo

One undo SHALL take back one thing the person did, however many cards it touched.

#### Scenario: A new note

- **WHEN** the person writes a new note and undoes
- **THEN** the note is gone with one undo

### Requirement: Files

A file that is not a picture SHALL be a card with its name, kind and size, and a film a picture of itself. Films and recordings SHALL play over the wall, a PDF SHALL open beside it, and any other file SHALL be saved. The server SHALL tell the kind from the content, and SHALL let a browser show only kinds that run nothing as a page of Wall. A file SHALL be at most as large as the owner chose (`settings`), 10 MB in the demo, and the app SHALL say so before it sends one.

#### Scenario: A film

- **WHEN** the person drops a film on a wall
- **THEN** its card shows a picture of it, and plays when it is opened

#### Scenario: A web page as a file

- **WHEN** someone opens a file that holds a page with a script
- **THEN** it is saved, and nothing of it runs

#### Scenario: Without a network

- **WHEN** a file is added without a network
- **THEN** its card is there, and the file is sent when the network is back

### Requirement: Tables

A table SHALL be a card with rows and columns, the first row their names, written cell by cell where it is. Its columns SHALL take the room their words need within the width of the card. Cells pasted from a spreadsheet, a Markdown table and a CSV file SHALL become one. Rows and columns with nothing in them SHALL not be kept. A table SHALL have at most 200 rows and 30 columns.

#### Scenario: From a spreadsheet

- **WHEN** the person pastes cells copied from a spreadsheet on a wall
- **THEN** they are a table there, and one undo takes it back

#### Scenario: A new row

- **WHEN** the person presses Tab in the last cell of the last row
- **THEN** a new row is there and its first cell is being written

#### Scenario: To a spreadsheet

- **WHEN** a cell that begins like a formula is saved as CSV
- **THEN** a spreadsheet shows it as words and runs nothing
