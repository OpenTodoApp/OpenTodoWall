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

### Requirement: A new card finds its place

A card added without pointing at a place SHALL go to the free place nearest to the middle of the window, and the window SHALL move to show it.

#### Scenario: A full wall

- **WHEN** the middle is covered by cards
- **THEN** the new card lies on none of them

### Requirement: Writing

`# ` SHALL make a heading, `- ` a bullet and `[ ] ` a box, and Enter SHALL go on with the list. A new note left empty SHALL leave no trace.

#### Scenario: Tick

- **WHEN** the person presses a box
- **THEN** the line is struck through, on every device

### Requirement: Sections move together

What lies in a section SHALL move with it.

#### Scenario: Drag a section

- **WHEN** the person drags a section by its name
- **THEN** the cards in it keep their places in it

### Requirement: Tidy up

Tidying SHALL put the chosen cards, or the whole wall, in columns where none lies on another, in reading order or by colour, and keep each card in its section.

#### Scenario: Undo

- **WHEN** the person undoes it
- **THEN** every card is back where it was

### Requirement: Undo

One undo SHALL take back one thing the person did, however many cards it touched.

#### Scenario: A new note

- **WHEN** the person writes a new note and undoes
- **THEN** the note is gone with one undo
