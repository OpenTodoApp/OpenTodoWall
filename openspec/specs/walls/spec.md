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
