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

### Requirement: Colours

Searching SHALL find pictures and colours like one chosen, or named in English or Italian.

#### Scenario: By name

- **WHEN** the person writes "blue"
- **THEN** pictures where blue stands out are found
