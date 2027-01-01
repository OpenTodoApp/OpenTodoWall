# settings Specification

## Purpose
Where the owner says how Wall is for them, laid out as in OpenTodo and Read.

## Requirements

### Requirement: A page of their own

The settings SHALL be a page beside the sidebar, at `/settings`, with each section at `/settings/<section>`: Account, Appearance, Keyboard, Pictures and files, OpenTodo, OpenTodo Read, Claude and agents, and About set apart. In a wide window the list of sections SHALL stand beside the one open; in a narrow one it SHALL be a page, and each section another with a way back. Leaving them SHALL show the wall that was open. Guests SHALL have none, and the demo only what works there.

#### Scenario: An address kept

- **WHEN** the owner opens `/settings/agents` from a bookmark
- **THEN** that section shows, and Escape shows the wall they were on

#### Scenario: On a phone

- **WHEN** the owner opens the settings on a phone and presses a section
- **THEN** the section fills the screen, and the button at the top goes back to the list

#### Scenario: In the demo

- **WHEN** a visitor of the demo opens the settings
- **THEN** there is no password to change and no app to connect

### Requirement: Light or dark

The owner SHALL choose light, dark, or what the device says, which holds until they choose. The choice SHALL be kept on the device and cover everything, the wall too.

#### Scenario: Dark on a light computer

- **WHEN** the owner chooses dark and opens Wall again
- **THEN** it is dark from the start, and the other devices are as they were

### Requirement: The language

Wall SHALL speak the first language of the device that it knows, or the one chosen in Account, kept on the device.

#### Scenario: Another language

- **WHEN** the owner chooses Italian on an English computer
- **THEN** every word is Italian there, at once

### Requirement: The keys

A section SHALL list every key and what it does. `?` SHALL open it.

#### Scenario: Forgotten

- **WHEN** the owner presses `?` on a wall
- **THEN** the list of keys shows

### Requirement: Pictures and files

A section SHALL show the space pictures and files take, and let the owner choose the most they may take (10 GB until they do), the largest file (50 MB, at most 200 MB), and whether the originals of heavy photos are kept (they are not). The demo SHALL NOT have it.

#### Scenario: How much there is

- **WHEN** the owner opens the section
- **THEN** it says how much is used, of how much

#### Scenario: A limit that cannot be

- **WHEN** a limit outside of these is sent
- **THEN** the answer is 400 `room`, and nothing changes

### Requirement: Space back

The same section SHALL say how much space pictures and files take that only deleted cards and walls show, and list them, with their size, before they go. They SHALL be deleted, for good, only when the owner confirms, and only those that were listed and are still not used. What was last sent in the past 7 days SHALL stay, as its card may still be on its way.

#### Scenario: A deleted film

- **WHEN** the owner deleted the card of a film of 40 MB that was added a month ago, and confirms
- **THEN** 40 MB are free, and the card, brought back, has no film

#### Scenario: Used again

- **WHEN** a file on the list is on a card again by the time the owner confirms
- **THEN** it stays

#### Scenario: Signed out

- **WHEN** someone signed out asks for the list or to delete
- **THEN** the answer is 401 `signed_out`

#### Scenario: In the demo

- **WHEN** a visitor of the demo asks to delete
- **THEN** the answer is 403 `demo`
