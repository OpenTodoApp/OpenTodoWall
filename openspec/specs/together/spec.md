# together Specification

## Purpose
Being on a wall at the same time, and showing it to others.

## Requirements

### Requirement: Seeing who is here

People on the same wall SHALL see each other's names, and where the others point, as it happens. Nothing of it SHALL be kept.

#### Scenario: Another wall

- **WHEN** the owner is on a wall a link does not reach
- **THEN** whoever came with that link does not see them

### Requirement: Following

A person SHALL follow what another looks at, until they move the wall themselves.

#### Scenario: Taking over

- **WHEN** someone who follows moves the wall
- **THEN** they stop following

### Requirement: Presenting

A wall SHALL be shown full screen, first whole and then one section after another in reading order, with the arrow keys or a click.

#### Scenario: From afar

- **WHEN** someone presents and others are on the wall
- **THEN** they are offered to follow, and see each section as it comes

#### Scenario: Nothing is written

- **WHEN** keys are pressed while presenting
- **THEN** nothing on the wall changes
