# phones Specification

## Purpose
The apps for iPhone and iPad and for Android: the walls by touch, and a quick way to keep something.

## Requirements

### Requirement: One's own server

The app SHALL open only the server the person enters, or the demo when they choose it, and make no request to anyone else. Over the internet it SHALL take only https; on a local network it SHALL take http after saying that others there can read along.

#### Scenario: A server of one's own

- **WHEN** the person enters the address of their Wall and signs in
- **THEN** their walls are on the phone

#### Scenario: A new server

- **WHEN** the server has no owner yet
- **THEN** the first account is made in the app, with the code of the server's log

#### Scenario: A server that asks for a certificate

- **WHEN** the server wants a certificate of the phone
- **THEN** the person chooses one, and it is shown only to that server

### Requirement: The same walls

The app SHALL show a wall as the web app does: the same words on the same lines, in the same places and order. `mobile/contract/wall.json` holds what the web app answers, and the tests of both apps SHALL give the same answers.

#### Scenario: A note on two devices

- **WHEN** the same note is open on a computer and on a phone
- **THEN** its lines break at the same words

### Requirement: Without a network

Everything that was on the phone SHALL open and change without a network, and meet the other devices when the network is back. What a change is, and which one wins, SHALL be as in `sync`.

#### Scenario: On a plane

- **WHEN** the person moves a card without a network, and the network is back later
- **THEN** the card is there on every device

#### Scenario: No room on the phone

- **WHEN** the phone cannot keep a change because its storage is full
- **THEN** the app says so, sends the change straight to the server, and tries to keep it again by itself

### Requirement: By touch

One finger SHALL move the wall, two fingers bring it closer or further, a tap choose, a second tap open or write, and a long press lift a card. Some of the wall SHALL stay on the screen. Everything a card can do by a gesture SHALL also be possible with a button and with a screen reader.

#### Scenario: A hard swipe

- **WHEN** the person swipes as far as they can
- **THEN** part of the wall is still on the screen

#### Scenario: With a screen reader

- **WHEN** a screen reader goes over a wall
- **THEN** it says each card in the order of the page, with what can be done with it

### Requirement: All a wall can do

What the web app can do with a card, the app SHALL do by touch: columns that make room while a card is held over them, marks and links in words, captions and crops, lining up, putting in front or behind, and locking. The walls SHALL be in the same order as on the web, the pinned ones first. With a column or one of its cards chosen, one button SHALL add a note to it.

#### Scenario: A card held over a column

- **WHEN** the person holds a card over a column
- **THEN** its cards make room, and the card takes the place that is free when it is let go

#### Scenario: A drawing over a column

- **WHEN** a drawing lies over a column whose cards are put in order
- **THEN** it stays where it was drawn, and goes along when the column is moved

#### Scenario: How a line looks

- **WHEN** the person taps a line
- **THEN** they can give it words, one of the pens' colours, dashes, an arrow at one end, at both or at none, and turn it the other way

#### Scenario: One picture after another

- **WHEN** a picture is open and the person swipes sideways
- **THEN** the next picture of the wall is there, in the order of the page

### Requirement: Copy and paste

Cards that are copied or cut SHALL go on any wall, with the lines between them, and as words in any other app. Cut and pasted, they SHALL be the same cards. Paste SHALL put there what was copied last, here or in another app. A wall SHALL go neither on itself nor on a wall inside it.

#### Scenario: To another wall

- **WHEN** the person cuts two cards joined by a line, opens another wall and pastes
- **THEN** both are there with their line, where there is room, and one undo takes them back

#### Scenario: From another app

- **WHEN** the person copies words or a picture in another app after copying cards
- **THEN** paste adds the words or the picture

### Requirement: How a wall is known

Each wall SHALL show its symbol on its colour beside its name, wherever walls are listed, on its card and over the wall itself, as the web app does. The person SHALL choose both from the menu of the wall.

#### Scenario: Chosen on the phone

- **WHEN** the person gives a wall a symbol and a colour on the phone
- **THEN** the web app shows the same

### Requirement: Drawing

The person SHALL draw with a finger or a pen, in the colours and widths of the web app, and take drawings away with a rubber. Once a pen was used, a finger SHALL move the wall while the person draws. A touch of the pen SHALL leave a dot. When the person is done, what they drew SHALL be chosen.

#### Scenario: A hand on the screen

- **WHEN** the person draws with a pen and a finger touches the wall
- **THEN** the wall moves, and nothing is drawn by the finger

### Requirement: Keep something

From the first screen, the person SHALL be able to keep words, photos, films, files, what the camera takes and what they say, on a wall they choose, the last one first. The same SHALL work from the share menu, a widget and the system's quick buttons, also while the app is closed. Without a network it SHALL wait on the phone and go later by itself.

#### Scenario: From another app

- **WHEN** the person shares a page to Wall without a network
- **THEN** it is on the wall once there is a network, without opening the app

#### Scenario: Too large

- **WHEN** a file is larger than the server takes
- **THEN** the app says so, names it, and keeps the rest

### Requirement: Beside the wall and from a template

What waits beside a wall SHALL be in the menu of the wall, with how many cards wait; pressing one SHALL put it on the wall in the middle of what the person sees, and the menu of a card SHALL have a way to put it aside. A wall SHALL be saved as a template from its menu; the person's templates SHALL be under their walls and on an empty wall. A link SHALL show the picture of its page when the person asks, and only the server SHALL ask the page.

#### Scenario: Put aside on the phone

- **WHEN** the person puts a card aside on the phone
- **THEN** it waits beside the same wall on the computer, with its lines and comments

#### Scenario: Begin on an empty wall

- **WHEN** the person presses their template on an empty wall
- **THEN** its cards are there in one step, and the template stays as it was

### Requirement: Heavy pictures from a phone

A picture longer than 2560 pixels, or heavier than 2 MB, SHALL be made light on the phone before it is sent, as in the browser (`cards`); one that moves SHALL stay as it is, and the app SHALL say so when it is too heavy. Where the owner keeps originals, the file as it was SHALL go too, without where it was taken, and SHALL be what the person can share from the picture up close. When the server has no space left, pictures and files SHALL wait on the phone and be sent again by themselves, and what is written SHALL go on being saved.

#### Scenario: A photo from the share menu

- **WHEN** the person shares a photo of 12 MB to Wall
- **THEN** a light one is on the wall, and the original beside it when the owner keeps those

#### Scenario: No space on the server

- **WHEN** the person adds a photo and the server's space is full
- **THEN** the app says so, the words written later are saved, and the photo is sent once there is space

### Requirement: What one says

A recording SHALL be kept as a sound. Its words SHALL be written beside it only when the phone can do that by itself: no sound leaves the phone for it.

#### Scenario: A phone that cannot

- **WHEN** the phone has no speech recognition of its own
- **THEN** the recording is kept without words

### Requirement: What the phone keeps

The walls SHALL be kept where only the app reads them, and the sign-in in the phone's own safe store. None of it SHALL be in a backup. Signing out SHALL take all of it off the phone, after asking when something has not reached the server.

#### Scenario: Signing out without a network

- **WHEN** some changes have not reached the server and the person signs out
- **THEN** the app says so and asks first

#### Scenario: A photo

- **WHEN** the person adds a photo
- **THEN** where it was taken is not sent with it
