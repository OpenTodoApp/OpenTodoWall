# walls Specification

## Purpose
Walls, walls inside walls, and moving around them.

## Requirements

### Requirement: Moving around

A person SHALL move a wall by dragging it, scrolling or two fingers, and zoom towards the pointer or between the fingers, smoothly with 1,000 cards on it.

#### Scenario: A finger that lets go

- **WHEN** a finger moves the wall and is lifted while it moves
- **THEN** the wall goes on, slower and slower, and stops at once at the next touch, or does not go on when the device asks for less motion

#### Scenario: The whole wall

- **WHEN** the person asks for the whole wall
- **THEN** every card is in sight, never larger than its own size

### Requirement: Walls inside walls

A wall SHALL hold cards that are other walls and show what is on them. Zooming into one SHALL open it, and zooming out of a wall SHALL lead back to the one it is on.

#### Scenario: In and out

- **WHEN** the person zooms into a wall's card until it fills the window, then out again
- **THEN** that wall opens, and then the first one is back with the card in its place

### Requirement: Names

A person SHALL give each wall a name, and see all of them at the side, those inside others below them.

#### Scenario: Deleted

- **WHEN** a wall is deleted
- **THEN** it goes from the side and can be restored from the deleted walls

### Requirement: A symbol and a colour

Each wall SHALL have a symbol on a colour, shown beside its name wherever a wall is listed, on its card and over the wall itself. A wall nobody chose a colour for SHALL have one of its own, the same on every device. Whoever may edit a wall SHALL choose both from a menu beside its name; there its owner SHALL also pin, duplicate and delete it. A copy SHALL keep them, and a wall begun from a template SHALL take the template's.

#### Scenario: Chosen

- **WHEN** the person gives a wall a colour and a symbol
- **THEN** the list, the card of the wall and every other device show them

#### Scenario: A name this version does not know

- **WHEN** a newer version wrote a symbol or a colour that this one cannot draw
- **THEN** the wall shows the plain symbol, or the colour it has by itself

### Requirement: All the walls

The owner SHALL see all the walls that are in no other wall on one page, each drawn as it is now with its name and when it was last worked on. Pinned walls SHALL come first, then the last ones worked on; work on a wall inside another counts for both. From there a wall SHALL be opened, pinned, duplicated and deleted. Pinning SHALL be the owner's only.

#### Scenario: Pinned

- **WHEN** the person pins a wall on one device
- **THEN** it comes first on every device, whatever is worked on next

#### Scenario: Where it was left

- **WHEN** the app is opened without the address of a wall
- **THEN** it shows the wall that was open last on that device

### Requirement: On a phone, a page

On a small screen a wall SHALL open as a page, its cards in reading order under the names of their sections, and SHALL be shown as the wall on request.

#### Scenario: Reading

- **WHEN** a wall with a section opens on a phone
- **THEN** the section's name is a title with its cards below it

#### Scenario: A tool on the page

- **WHEN** the person presses "Note" while a wall is shown as a page
- **THEN** the wall is shown with a new note, and what is typed goes in it

### Requirement: Names of the tools

A button SHALL say its name, and the key that does the same, when a mouse rests on it. No two tools SHALL look alike.

#### Scenario: Only symbols

- **WHEN** the window is too narrow for the words, and the mouse rests on a tool
- **THEN** its name is shown over it at once

### Requirement: Beginning

An empty wall SHALL offer templates, each drawn small as it will be. Choosing one SHALL put its cards on the wall in one step, and give the wall its name unless the person named it.

#### Scenario: A brainstorm

- **WHEN** the person makes a new wall and chooses Brainstorm
- **THEN** the wall is called Brainstorm and has the question with ideas around it

### Requirement: Templates of one's own

The owner SHALL be able to save a wall as a template: a copy, with the walls inside it, that stays as it is when the wall changes. An empty wall SHALL offer the owner's templates before the others. A template SHALL be shown under all the walls, where it is opened, changed and deleted as a wall, and SHALL NOT be listed or searched among the walls. Guests SHALL see none.

#### Scenario: Begin from one

- **WHEN** the owner presses their template on an empty wall
- **THEN** the wall has all that is on it, in one step, and its name and look unless the owner named the wall

### Requirement: Duplicating

A wall SHALL be duplicated with its cards, lines and the walls inside it. The copy SHALL share nothing with the first: a change to one is not seen on the other. Comments stay with the first.

#### Scenario: A wall used as a template

- **WHEN** the person duplicates a wall and changes the copy
- **THEN** the first is as it was

### Requirement: In every browser

A wall SHALL work in Chrome, Firefox and Safari, with a mouse, a trackpad and fingers: two fingers, or a pinch on a trackpad, zoom the wall and never the page. What one writes on a phone SHALL stay in sight above the keyboard.

#### Scenario: A private window of Safari

- **WHEN** the person adds a picture where the browser keeps no files
- **THEN** it is on the wall and reaches the server as any other

#### Scenario: The keyboard opens

- **WHEN** the person writes in a note at the bottom of a phone's screen
- **THEN** the note moves up until it is above the keyboard

### Requirement: Without a mouse

Everything on a wall SHALL be reached with the keys alone, and a screen reader SHALL say what is selected: what it is, its words, what it is connected to and where it is among the others. The keyboard SHALL never be held on the wall.

#### Scenario: From card to card

- **WHEN** one presses Tab on a wall
- **THEN** the next card, as one reads the wall, is selected, comes in sight and is said; after the last one Tab goes on to the buttons

#### Scenario: What can be done with a card

- **WHEN** one presses Shift F10 or the menu key with a card selected
- **THEN** the keys go along what can be done with it, and Escape goes back to the card

#### Scenario: Off a large wall

- **WHEN** one presses Escape and then Tab
- **THEN** they are off the wall, however many cards are on it

#### Scenario: Read as a page

- **WHEN** one asks for a wall as a page, on a phone or a computer
- **THEN** its cards are read one after the other, with their headings, lists and pictures
