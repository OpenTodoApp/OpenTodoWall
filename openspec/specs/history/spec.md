# history Specification

## Purpose
What a wall was before, moment by moment, and going back to it.

## Requirements

### Requirement: Going back in time

The app SHALL show a wall as it was after each thing done to it, and make it so again on request, as one step that can be undone.

#### Scenario: Go back

- **WHEN** the person drags to an earlier moment and goes back to it
- **THEN** the wall is as it was then, and undo brings back the one before

#### Scenario: Without a network

- **WHEN** the history is opened without a network
- **THEN** the app says that it needs a connection

#### Scenario: Signed out

- **WHEN** someone signed out asks for a history
- **THEN** the answer is 401 `signed_out`
