# walls Specification

## Purpose
Walls, walls inside walls, and moving around them.

## Requirements

### Requirement: Moving around

A person SHALL move a wall by dragging it, scrolling or two fingers, and zoom towards the pointer or between the fingers, smoothly with 1,000 cards on it.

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

### Requirement: On a phone, a page

On a small screen a wall SHALL open as a page, its cards in reading order under the names of their sections, and SHALL be shown as the wall on request.

#### Scenario: Reading

- **WHEN** a wall with a section opens on a phone
- **THEN** the section's name is a title with its cards below it
