## ADDED Requirements

### Requirement: Reuse creative pages across modes
The desktop host SHALL reuse existing creative pages and preserve the selected creative page and the last work page when switching modes.

#### Scenario: Return from creation to a tool
- **WHEN** a user opens creative mode from a work page and then returns
- **THEN** the last work page is restored and creative tasks remain managed by the existing runtime

### Requirement: Load the editor on explicit intent
The workspace SHALL overlap canvas module loading with project IO after an explicit open action and SHALL NOT preload the editor solely for listing projects.

#### Scenario: Open a slow historical project
- **WHEN** project data is still loading after a user opens it
- **THEN** canvas shell and renderer loading may proceed, but navigation waits for successful project activation

#### Scenario: Navigate away during project loading
- **WHEN** a user leaves the project page or mode before the open operation finishes
- **THEN** the completed IO does not navigate them back to canvas or display a stale operation error

### Requirement: Independent thumbnail and original loading
The image component SHALL start thumbnail and original cache reads independently, prevent late previews from replacing an adopted original, and release stale Blob URLs.

#### Scenario: Thumbnail stalls
- **WHEN** the original is available while the thumbnail read is pending
- **THEN** the original is displayed without waiting for the thumbnail

#### Scenario: Preview arrives first
- **WHEN** a preview loads before the original
- **THEN** it is displayed without marking the canvas result ready, until the original loads

#### Scenario: Source changes or component unmounts
- **WHEN** pending thumbnail or original reads resolve after source replacement or unmount
- **THEN** their Blob URLs are released and they do not replace the active image

#### Scenario: Original recovered through the error path
- **WHEN** cache retry has adopted an original while the initial thumbnail read is pending
- **THEN** the late thumbnail is released without replacing or revoking the original
