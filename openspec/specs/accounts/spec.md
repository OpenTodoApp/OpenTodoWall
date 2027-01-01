# accounts Specification

## Purpose
Who a server belongs to: the one person who sets it up, signing in, and sessions.

## Requirements

### Requirement: The owner is made with the code in the log

While no account exists, the server SHALL write a setup code in its log, or take the one in `OTW_SETUP_CODE`, and make the owner's account with it. A server SHALL have one account.

A link that ends in `#code=<code>` SHALL fill in the code, and the app SHALL take it out of the address. With `OTW_PUBLIC_URL` set, the log SHALL have that link too.

#### Scenario: Wrong code

- **WHEN** someone sends setup with another code
- **THEN** the answer is 403 `wrong_code` and no account is made

#### Scenario: A link with the code

- **WHEN** someone opens `/#code=ABCD-EFGH-JKLM` on a server without an owner
- **THEN** the form has the code in it, and the address no longer does

#### Scenario: Second owner

- **WHEN** setup is sent again after the owner exists
- **THEN** the answer is 409 `set_up`

### Requirement: Signing in

The owner SHALL sign in with their email address, in any case, and password. More than ten attempts a minute from one address SHALL be refused.

#### Scenario: Wrong password

- **WHEN** the password is wrong
- **THEN** the answer is 401 `wrong_sign_in`, the same as for an unknown address

#### Scenario: Too many

- **WHEN** an eleventh attempt comes within a minute
- **THEN** the answer is 429 `slow_down`

### Requirement: Changing the password

Changing the password SHALL need the one now, and SHALL sign out every other device. `opentodowall reset-password` SHALL give a new one to whoever can reach the server's data.

#### Scenario: Signed out

- **WHEN** someone without a session asks to change it
- **THEN** the answer is 401 `signed_out`

### Requirement: Changing the name and the address

The owner SHALL be able to change their name, and the email address they sign in with. Another address SHALL take the password, and count as an attempt to sign in.

#### Scenario: Another address without the password

- **WHEN** someone at a device left open gives another address and a wrong password
- **THEN** the answer is 401 `wrong_sign_in` and the address stays

### Requirement: Signing out leaves nothing behind

Signing out SHALL delete the walls and pictures kept on the device. When some changes have not reached the server, the app SHALL say so first.

#### Scenario: Changes waiting

- **WHEN** the owner signs out without a network after writing a note
- **THEN** the app asks before deleting it

### Requirement: Welcome

The first time the owner opens Wall, a dialog SHALL welcome them with links to Buy Me a Coffee, GitHub Sponsors and the source on GitHub, each opening a new tab and loading nothing from there. Closing it SHALL be kept on the server, so that no device shows it again. It SHALL not be shown to guests or in the demo. The two links to support Wall SHALL stay in Settings, under About.

#### Scenario: A second device

- **WHEN** the owner closed the welcome on the computer and signs in on the phone
- **THEN** the phone shows the wall and no welcome

#### Scenario: A guest

- **WHEN** someone opens a link to a wall
- **THEN** no welcome is shown
