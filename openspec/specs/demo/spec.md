# demo Specification

## Purpose
A public server where anyone tries the app without an account, and leaves nothing behind.

## Requirements

### Requirement: Each visitor gets walls of their own

A server started with `OTW_DEMO=true` SHALL offer **Try the demo** instead of signing in. A visitor SHALL get a sandbox with sample walls that have a past, which nobody else sees. Any other server SHALL answer 404 `not_found`.

#### Scenario: Two visitors

- **WHEN** two people try the demo and one writes a note
- **THEN** the other does not find it

#### Scenario: Signed out

- **WHEN** someone without a sandbox asks the demo for its walls
- **THEN** the answer is 401 `signed_out`

### Requirement: The demo cleans up after itself

A sandbox SHALL be deleted after a day and when the server starts. There SHALL be at most 40 at once, 3 of them from one address, and 50 MB sent to each, in pictures of up to 10 MB; one unused for 20 minutes SHALL make room for a new visitor.

#### Scenario: Full

- **WHEN** 40 people are using the demo and another comes
- **THEN** the answer is 503 `demo_full`, and the app says to try again in a few minutes

#### Scenario: One person opens many

- **WHEN** a fourth sandbox is asked for from an address whose three are in use
- **THEN** the answer is 429 `demo_many`, and other people still get theirs

#### Scenario: A heavy picture

- **WHEN** a visitor adds a picture of more than 10 MB
- **THEN** the app says so, and it is not sent

### Requirement: Nobody owns the demo

Setting up and signing in SHALL be refused on the demo, also with the code of the log.

#### Scenario: Setup

- **WHEN** someone sends setup to the demo with the right code
- **THEN** the answer is 409 `set_up`
