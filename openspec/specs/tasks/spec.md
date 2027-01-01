# tasks Specification

## Purpose
Tasks of OpenTodo as cards on a wall, the same in both places.

## Requirements

### Requirement: One task in two places

A task card SHALL have the name, day and state of its task. A change in either place SHALL reach the other; when both changed the same field, OpenTodo's SHALL win.

#### Scenario: Tick on the wall

- **WHEN** the person ticks a task on the wall
- **THEN** it is done in OpenTodo

#### Scenario: Changed in OpenTodo

- **WHEN** the task gets another name in OpenTodo
- **THEN** the card has it within about a minute

### Requirement: OpenTodo out of reach

While OpenTodo cannot be reached, cards SHALL show what was last seen, and what the person changes SHALL be sent when it is back.

#### Scenario: Ticked meanwhile

- **WHEN** the person ticks a task while OpenTodo is down
- **THEN** the task is done in OpenTodo once it answers

### Requirement: New tasks from a wall

A task written on a wall, and the lines of a list or note made into tasks, SHALL be made in OpenTodo once each, in the project chosen in Settings.

#### Scenario: The answer is lost

- **WHEN** OpenTodo makes the task and its answer does not arrive
- **THEN** trying again makes no second task

### Requirement: Taking a card away

Removing a task's card SHALL leave the task in OpenTodo.

#### Scenario: Remove

- **WHEN** the person deletes the card
- **THEN** the task is still in OpenTodo
