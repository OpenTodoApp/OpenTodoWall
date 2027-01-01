# sharing Specification

## Purpose
Letting people without an account in to one wall, by a link.

## Requirements

### Requirement: Links

The owner SHALL make links to a wall that let whoever has them view, comment or edit, copy them again later, and end each of them.

#### Scenario: Opened

- **WHEN** someone opens a link
- **THEN** they see the wall without making an account; to comment or edit they first say their name

#### Scenario: Ended

- **WHEN** the owner ends a link
- **THEN** the wall closes for everyone who came through it, at once, and what their devices kept of it is deleted

#### Scenario: The demo

- **WHEN** the server is a public demo
- **THEN** it makes no links

### Requirement: What a link reaches

A link SHALL reach its wall and the walls inside it, and nothing else on the server.

#### Scenario: Out of sight

- **WHEN** the owner moves a card to a wall the link does not reach, or deletes it
- **THEN** guests no longer get it, and their devices forget it

#### Scenario: A way in

- **WHEN** a guest writes something that points to a wall the link does not reach, or brings back what the owner deleted
- **THEN** the server refuses it

### Requirement: What guests may do

A link to view SHALL change nothing; a link to comment SHALL only write comments; a link to edit SHALL change what is on the wall, as the owner does.

#### Scenario: What stays the owner's

- **WHEN** a guest who may edit deletes the shared wall, or makes a task
- **THEN** the server refuses it

#### Scenario: Taken back

- **WHEN** a guest changed something
- **THEN** it is in the history of the wall, and the owner can go back to before it

#### Scenario: Pictures

- **WHEN** more than 1 GB of pictures came through one link
- **THEN** it takes no more

#### Scenario: Words without end

- **WHEN** more than 100 MB of changes came through one link
- **THEN** it takes no more, the guest reads that the link is full, and what they wrote stays on their device

#### Scenario: A crowd

- **WHEN** 200 windows are open on a wall through one link
- **THEN** another one opens the wall but does not hear what changes, and the owner and other links are as before
