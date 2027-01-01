# export Specification

## Purpose
Taking the walls away: as one picture, or whole in an open format.

## Requirements

### Requirement: As a picture

A wall SHALL be saved as one PNG with everything on it.

#### Scenario: A large wall

- **WHEN** the wall is larger than a browser can draw
- **THEN** the picture is made smaller, and nothing is cut

### Requirement: As a PDF

A wall SHALL be saved as a PDF, with a page for it and one for each wall inside it, always light. Its words SHALL be found and copied in a reader, its links SHALL open, and a card of a wall SHALL go to that wall's page. It SHALL be made on the device.

#### Scenario: Sent to a client

- **WHEN** someone opens the PDF and searches for a word of a note
- **THEN** the reader shows it where it stands on the wall

### Requirement: As Markdown

A wall SHALL be saved as its words, a file for each wall, read section by section, with pictures and files beside them in a zip. A wall with words alone SHALL be one `.md` file.

#### Scenario: A wall of notes

- **WHEN** a wall has only notes and links
- **THEN** one file is saved, with a headline for each section

### Requirement: As JSON Canvas

A wall SHALL be saved, with the walls inside it and their pictures, as JSON Canvas files in a zip.

#### Scenario: Open elsewhere

- **WHEN** the zip is unpacked into an Obsidian vault
- **THEN** the walls open with their cards, lines, sections and pictures
