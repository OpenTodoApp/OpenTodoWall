# export Specification

## Purpose
Taking the walls away: as one picture, or whole in an open format.

## Requirements

### Requirement: As a picture

A wall SHALL be saved as one PNG with everything on it.

#### Scenario: A large wall

- **WHEN** the wall is larger than a browser can draw
- **THEN** the picture is made smaller, and nothing is cut

### Requirement: As JSON Canvas

A wall SHALL be saved, with the walls inside it and their pictures, as JSON Canvas files in a zip.

#### Scenario: Open elsewhere

- **WHEN** the zip is unpacked into an Obsidian vault
- **THEN** the walls open with their cards, lines, sections and pictures
