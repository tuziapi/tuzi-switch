## ADDED Requirements
### Requirement: Bounded interactive work
The desktop creative workspaces SHALL avoid redundant sidebar render updates within one animation frame and same-size photo buffer resets.

#### Scenario: Continuous sidebar drag
- **WHEN** several pointer moves arrive before the next frame
- **THEN** the workbench applies only the latest width for that frame, commits the final width on completion, and restores the previous width on cancellation.

#### Scenario: Continuous photo crop
- **WHEN** crop position changes without output dimension changes
- **THEN** the photo is redrawn without assigning unchanged canvas dimensions, while export still uses the requested full dimensions.

### Requirement: Durable coalesced board persistence
The workspace SHALL keep at most one active and one latest pending storage snapshot per board, without reporting completion before a covering snapshot is durable.

#### Scenario: Rapid edits during an active write
- **WHEN** multiple complete snapshots arrive while one write is active
- **THEN** the latest pending snapshot replaces intermediate pending snapshots, and their callers settle after the covering write completes.

#### Scenario: Storage error and retry
- **WHEN** a queued write fails
- **THEN** affected callers receive the error and the workspace retains unsaved state for retry.

#### Scenario: Deletion and clearing
- **WHEN** a board is deleted or content is cleared while saves are pending
- **THEN** pending saves drain before removal so older writes cannot resurrect removed content.
