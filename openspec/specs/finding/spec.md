# finding Specification

## Purpose
Finding cards by their words or their colours, on every wall.

## Requirements

### Requirement: Words

Searching SHALL find the cards with all of the words, whatever their case and accents, on every wall that is not deleted, without a network too.

#### Scenario: Accents

- **WHEN** the person looks for "caffe"
- **THEN** a note with "Caffè" is found

#### Scenario: Go there

- **WHEN** the person chooses what was found
- **THEN** its wall opens with the card in sight

### Requirement: One field for everything

The field that searches SHALL also go to walls by the beginnings of the words of their names, and do what the app can do at that moment, showing the key that does the same. It SHALL be usable with the keyboard alone. Before anything is written it SHALL offer the last walls worked on and what can be done.

#### Scenario: Going to a wall

- **WHEN** the person opens it, writes "kit" and presses Enter
- **THEN** the wall Kitchen opens

#### Scenario: A guest who can only look

- **WHEN** a guest without the right to edit opens it
- **THEN** it offers nothing that changes the wall

### Requirement: Colours

Searching SHALL find pictures and colours like one chosen, or named in English or Italian.

#### Scenario: By name

- **WHEN** the person writes "blue"
- **THEN** pictures where blue stands out are found
