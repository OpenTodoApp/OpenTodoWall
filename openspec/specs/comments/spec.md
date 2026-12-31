# comments Specification

## Purpose
Talking about a card beside it, without changing what is on the wall.

## Requirements

### Requirement: Saying something about a card

The owner, and guests whose link lets them, SHALL write comments on a card, answer them, and settle them.

#### Scenario: Waiting

- **WHEN** a card has comments that are not settled
- **THEN** it shows how many, on every device

#### Scenario: Settled

- **WHEN** someone settles what was said about a card
- **THEN** the number goes from the card, and the words can still be read

### Requirement: Who said it

A comment SHALL show the name of whoever wrote it, and say when it was a guest; only they, or the owner, SHALL change or delete it.

#### Scenario: Another's name

- **WHEN** a guest gives the owner's name
- **THEN** their comments still say that a guest wrote them
