# agents Specification

## Purpose
What Claude, other agents and the command line can do.

## Requirements

### Requirement: Tokens

The person SHALL make and delete tokens in Settings. A token SHALL be shown once and kept hashed. It SHALL open the tools and nothing else.

#### Scenario: Another route

- **WHEN** a token is used to change the account, the connected apps or tokens
- **THEN** the answer is 403 `no_tokens`

#### Scenario: Deleted

- **WHEN** a deleted token is used
- **THEN** the answer is 401 `signed_out`

### Requirement: Tools

The same tools SHALL be at `/mcp` (Streamable HTTP) and at `POST /api/v1/tools/{name}`: list and read walls, find, see a picture, make a wall, and add, change, remove and connect cards. One call that writes SHALL be one step of the history.

#### Scenario: Cards without places

- **WHEN** an agent adds cards to a wall
- **THEN** they lie on no other card

#### Scenario: A section

- **WHEN** it names a section that is not there
- **THEN** the section is made around the new cards

### Requirement: The command line

`otw` SHALL do from a terminal what the tools do, and SHALL ask for the token so that it is not in the shell's history.

#### Scenario: Not signed in

- **WHEN** `otw walls` runs before `otw login`
- **THEN** it says to sign in first
