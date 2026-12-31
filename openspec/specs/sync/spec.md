# sync Specification

## Purpose
The same walls on every device, with or without a network.

## Requirements

### Requirement: Without a network

The app SHALL open and take every change without a network, keep them on the device, and send them when the network is back.

#### Scenario: On the ferry

- **WHEN** the person writes a note without a network, closes the app and opens it again
- **THEN** the note is there, and the app says that it is offline

### Requirement: Two devices agree

Changes to different things, or to different fields of one, SHALL both hold. Of two changes to one field, the later SHALL hold on every device.

#### Scenario: Both at once

- **WHEN** one device moves a card while another writes in it
- **THEN** the card has the new place and the new words on both

### Requirement: By itself

A change SHALL appear on the other open devices within a few seconds, without reloading.

#### Scenario: Open on both

- **WHEN** a card is ticked on the phone
- **THEN** it is ticked on the computer

### Requirement: What the server refuses

The server SHALL refuse changes from someone signed out (401 `signed_out`), that it cannot read (400 `unclear`), or from a clock more than five minutes ahead (409 `clock`); the app SHALL stamp the last again and go on. One change that cannot be read SHALL NOT hold back the others.

#### Scenario: Clock ahead

- **WHEN** a device's clock is an hour ahead
- **THEN** its changes arrive with the server's time

#### Scenario: Signed out

- **WHEN** the session has ended
- **THEN** what is on the device waits, and the app asks to sign in

### Requirement: Pictures

The server SHALL keep PNG, JPEG, WebP, GIF and AVIF pictures of up to 40 MB, known by their content.

#### Scenario: Not a picture

- **WHEN** another kind of file is sent
- **THEN** the answer is 415 `picture`

#### Scenario: Signed out

- **WHEN** someone signed out asks for a picture
- **THEN** the answer is 401 `signed_out`
