# sync Specification

## Purpose
The same walls on every device, with or without a network.

## Requirements

### Requirement: Without a network

The app SHALL open and take every change without a network, keep them on the device, and send them when the network is back.

A server that does not answer SHALL NOT keep the app waiting for more than a few seconds. Leaving the page SHALL keep what was done until that moment, the words in an open field too.

#### Scenario: A silent server

- **WHEN** the connection to the server is taken and nothing is said
- **THEN** the app opens with what is on the device

#### Scenario: The page goes while one writes

- **WHEN** the page is closed in the middle of a note
- **THEN** the words are there when it opens again

#### Scenario: On the ferry

- **WHEN** the person writes a note without a network, closes the app and opens it again
- **THEN** the note is there, and the app says that it is offline

### Requirement: Two devices agree

Changes to different things, or to different fields of one, SHALL both hold. Of two changes to one field, the later SHALL hold on every device.

#### Scenario: Both at once

- **WHEN** one device moves a card while another writes in it
- **THEN** the card has the new place and the new words on both

### Requirement: Two people in one note

When someone else changes a note while it is being written, what each of them wrote SHALL be kept: changes to different lines together, and both where they changed the same. Opening a note and changing nothing SHALL write nothing.

#### Scenario: A list

- **WHEN** one adds a line to a list while another ticks a box in it
- **THEN** the list has the new line and the box ticked

### Requirement: A server that lost something

When the server does not have the last change a device saw, as after going back to a backup, the device SHALL take everything from it and send it everything it has itself.

#### Scenario: Yesterday's backup

- **WHEN** the server goes back to yesterday's backup and a device that was used today opens
- **THEN** today's changes are on the server again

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

The server SHALL keep PNG, JPEG, WebP, GIF and AVIF pictures of up to 10 MB, known by their content.

#### Scenario: Too heavy

- **WHEN** a picture of more than 10 MB is sent, by whatever app
- **THEN** the answer is 413 `too_large`

#### Scenario: Not a picture

- **WHEN** another kind of file is sent
- **THEN** the answer is 415 `picture`

#### Scenario: Signed out

- **WHEN** someone signed out asks for a picture
- **THEN** the answer is 401 `signed_out`

### Requirement: Room on the server

The server SHALL hold every sender, guests and phones too, to the largest file and the space the owner chose (`settings`). What it has no room for SHALL wait on the device and be sent again later; words SHALL NOT wait for it. What is there already SHALL stay, whatever the limits become.

#### Scenario: No room

- **WHEN** a picture is added and the space is full
- **THEN** the answer is 507 `no_room`, the app says so, its card arrives, and the picture goes once there is room

#### Scenario: A lower limit

- **WHEN** the owner chooses less space than is in use
- **THEN** nothing is deleted, and nothing more is taken

#### Scenario: Signed out

- **WHEN** someone signed out asks for the limits or changes them
- **THEN** the answer is 401 `signed_out`
