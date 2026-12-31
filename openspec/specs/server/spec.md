# server Specification

## Purpose
Running a server: its settings, its backups and who may write to it.

## Requirements

### Requirement: Nothing to set

The server SHALL start without any setting, keep everything in one folder, and make no request to anyone.

#### Scenario: A wrong setting

- **WHEN** a variable cannot be read
- **THEN** the server does not start and names it

### Requirement: Backups

The server SHALL copy its database every day, while it runs, and keep the newest seven or as many as `OTW_BACKUPS` says.

#### Scenario: Eighth day

- **WHEN** an eighth copy is made
- **THEN** the oldest is deleted

### Requirement: Only from its own page

A request that changes something SHALL be refused unless it comes from the app's own address.

#### Scenario: Another site

- **WHEN** a page of another site sends a change with the owner's cookie
- **THEN** the answer is 403 `wrong_address`

### Requirement: About

The app SHALL say which version runs, and link to the guide, to where problems are reported, to the source and to the ways to support it. Nothing SHALL be loaded from those pages.

#### Scenario: Opened

- **WHEN** the person opens About without a network
- **THEN** it shows, and only following a link needs the network
