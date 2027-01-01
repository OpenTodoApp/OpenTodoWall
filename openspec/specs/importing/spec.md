# importing Specification

## Purpose
Bringing boards and pages from other apps, so that nobody starts again from an empty wall.

## Requirements

### Requirement: Files

JSON Canvas files, Markdown and text pages, and zips of them with their pictures SHALL be added by dropping them on a wall or by choosing them where pictures are chosen. A canvas SHALL keep its cards, groups, colours, lines, pictures and the canvases inside it where they were. A page SHALL become a wall with a section for each headline; a short one SHALL be a note.

#### Scenario: Out and in

- **WHEN** a wall saved as JSON Canvas is dropped on a wall
- **THEN** it is there with the walls inside it, every card in its place

#### Scenario: A broken file

- **WHEN** a file cannot be read
- **THEN** the app says which one, and nothing is added

### Requirement: A Milanote board

On a Milanote board, the browser extension SHALL take the whole board, with the boards in it, to the person's Wall: places, columns, colours, words, tasks, links, lines, pictures and files. It SHALL read the board in Milanote's page, as the person signed in there, only when they press it, and SHALL change nothing there.

#### Scenario: Take a board

- **WHEN** the person presses the extension on a board
- **THEN** Wall says how many cards, pictures and walls came, and adds them when the person presses Add

#### Scenario: Milanote refuses

- **WHEN** the board cannot be read
- **THEN** the button of the extension shows it and says what to do, and Wall is not opened

#### Scenario: A column taller than it was

- **WHEN** a card or a column takes more room here than there
- **THEN** what stood under it moves down, and no card is covered that was not before

### Requirement: Nothing lost in silence

What is brought SHALL be one step to undo. Its pictures and files SHALL be kept on this server. One that cannot be fetched SHALL leave a link to where it is, and the app SHALL say how many there are, and how many things had no place.

#### Scenario: A picture is gone

- **WHEN** a picture of the board answers with an error
- **THEN** a link to it stands in its place, and the app says so

#### Scenario: Undo

- **WHEN** the person undoes it
- **THEN** every wall and card that came is gone
