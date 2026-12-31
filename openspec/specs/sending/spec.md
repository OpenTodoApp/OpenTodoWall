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

### Requirement: From the browser

The browser extension SHALL open `/add` with the picture, link, words or page that was pressed. It SHALL hold no token and ask no permission for a site. A Milanote board is taken whole (`importing`).

#### Scenario: A picture

- **WHEN** the person adds a picture of a page
- **THEN** the server fetches it once, and the card keeps the address of the page

#### Scenario: Not a picture

- **WHEN** the address answers something else, or cannot be reached
- **THEN** nothing of the answer is shown, and the app says that the picture could not be fetched
