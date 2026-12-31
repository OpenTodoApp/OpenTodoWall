# connections Specification

## Purpose
The person's OpenTodo and Read, connected to their Wall.

## Requirements

### Requirement: Connecting is optional

Each app SHALL be connected in Account with its address and a token, checked before it is kept. Without one, nothing of that app SHALL show.

#### Scenario: Wrong token

- **WHEN** the app refuses the token
- **THEN** nothing is kept and the person is told that the token is wrong

#### Scenario: Encrypted account

- **WHEN** the OpenTodo account is end-to-end encrypted
- **THEN** connecting is refused, and the app says why

### Requirement: Tokens stay on the server

The server SHALL keep the tokens encrypted and SHALL NOT send them to the browser, nor to another site on a redirect. Private addresses SHALL be refused unless `OTW_ALLOW_PRIVATE=true`.

#### Scenario: Asked for its connections

- **WHEN** the app asks which apps are connected
- **THEN** the answer has their addresses and names, and no token

### Requirement: The shelf

Tasks from OpenTodo, and articles and highlights from Read, SHALL be listed beside the wall, to drag onto it or press.

#### Scenario: A highlight

- **WHEN** the person drags a highlight onto the wall
- **THEN** it becomes a note with its words and the title of its article
