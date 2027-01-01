# sending Specification

## Purpose
Bringing things to a wall from other apps and from the browser.

## Requirements

### Requirement: Nothing without the person

What arrives at `/add` SHALL be shown with a choice of wall, the last one chosen first, and SHALL be added only when the person presses **Add**.

#### Scenario: A website opens it

- **WHEN** another site opens `/add` with an address
- **THEN** nothing is on any wall until the person presses Add

### Requirement: From the phone

The installed app SHALL be in the phone's share menu, where the browser allows it, for pictures, links and text.

#### Scenario: Share pictures

- **WHEN** the person shares pictures to Wall
- **THEN** they see them and choose a wall

### Requirement: From the phone apps

A phone app SHALL be able to send notes, links, pictures and files while it is closed or after it was without a network, with a key made when the person signed in on it. The key SHALL list the walls and add to them, and do nothing else. What is sent SHALL land in a section of the wall the person chose, or of the first wall when that one is gone by then. Sending the same thing twice SHALL add it once.

#### Scenario: The answer got lost

- **WHEN** a phone sends again what the server already has
- **THEN** the wall shows it once

#### Scenario: The wall was deleted meanwhile

- **WHEN** a phone sends to a wall that is gone
- **THEN** what it sends is on the first wall

#### Scenario: A phone is lost

- **WHEN** the owner changes the password, or deletes the phone in Settings
- **THEN** its key opens nothing

### Requirement: From the browser

The browser extension SHALL open `/add` with the picture, link, words or page that was pressed. It SHALL hold no token and ask no permission for a site. A Milanote board is taken whole (`importing`).

#### Scenario: A picture

- **WHEN** the person adds a picture of a page
- **THEN** the server fetches it once, and the card keeps the address of the page

#### Scenario: Not a picture

- **WHEN** the address answers something else, or cannot be reached
- **THEN** nothing of the answer is shown, and the app says that the picture could not be fetched
