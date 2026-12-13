## ADDED Requirements
### Requirement: Independent workspaces
The client SHALL let users work with photos and commerce without loading every historical image or waiting for canvas initialization.
#### Scenario: Interrupted history
- **WHEN** an old batch is unreadable
- **THEN** preserve it and let the user start unrelated work without replaying paid requests.
### Requirement: Updates
The client SHALL share one signed download session across settings, canvas and reminders.
#### Scenario: Background download
- **WHEN** the dialog closes during download
- **THEN** show progress in settings and require explicit installation after saving work.

### Requirement: Original image transfer
The desktop SHALL send original image bytes with bounded metadata and keep the existing validation and cancellation behavior.
#### Scenario: Older renderer
- **WHEN** a bundled legacy client sends the previous JSON image request
- **THEN** the same format, pixel and size checks apply.

### Requirement: Incremental transcript reading
The desktop SHALL process Hermes JSONL messages incrementally during display and search.
#### Scenario: Search hit
- **WHEN** a readable message matches
- **THEN** search stops reading that transcript and does not collect the remaining messages.
