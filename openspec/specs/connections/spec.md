# connections Specification

## Purpose
The person's OpenTodo and Read, connected to their Wall.

## Requirements

### Requirement: Connecting is optional

Each app SHALL be connected in Settings with its address and a token, checked before it is kept. Without one, nothing of that app SHALL show.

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

### Requirement: The other apps are a press away

The owner's other apps of the family SHALL be links at the side, as OpenTodo lists them; those connected here SHALL be there also when OpenTodo keeps no list. Without a connection, none SHALL show.

#### Scenario: An address that is not one

- **WHEN** the list has an address that is not http or https
- **THEN** that app is not shown

### Requirement: Wall is on OpenTodo's list

A connected Wall that knows its own address SHALL put itself on the list OpenTodo keeps of the person's apps, say so again once a day and when the address changes, and leave it when it is disconnected.

#### Scenario: OpenTodo does not answer

- **WHEN** the person disconnects OpenTodo while it does not answer
- **THEN** it is disconnected within seconds, and the person can take Wall off the list there
