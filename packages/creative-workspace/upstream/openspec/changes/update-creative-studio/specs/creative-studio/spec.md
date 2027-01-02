## ADDED Requirements

### Requirement: Unified studio navigation
The desktop SHALL provide a single identity row and compact creative navigation using the existing project, ecommerce, canvas and ID photo pages.

#### Scenario: Creative roundtrip
- **WHEN** the user switches between work and creative modes
- **THEN** existing page and work tool selections are restored and background creative tasks remain active.

### Requirement: Focused ecommerce presentation
The ecommerce workspace SHALL place work previews centrally and retain all existing task choices and parameters in an adjustable right inspector.

#### Scenario: Collapsed inspector
- **WHEN** the inspector is collapsed, resized or reopened
- **THEN** drafts and generation parameters remain intact without triggering a model request.

#### Scenario: Task selection
- **WHEN** the user selects an image, apparel or video task
- **THEN** its existing input, planning, history and result operations remain reachable.

### Requirement: Lightweight project and image presentation
The studio SHALL preserve existing lazy editor loading and media URL lifetimes without requiring a new project data model.

#### Scenario: Project listing
- **WHEN** the user opens projects
- **THEN** only existing project metadata is used for the list and the canvas editor is loaded on explicit open intent.

#### Scenario: Image selection
- **WHEN** the user selects a result thumbnail
- **THEN** the corresponding existing result is previewed and original-image and export operations retain their existing semantics.

### Requirement: Series overview and single editing
The workspace SHALL display only actual generated results in its series overview and reuse existing preview URLs.

#### Scenario: Series selection and original comparison
- **WHEN** a user selects a series image and compares an uploaded original
- **THEN** returning to the result preserves its identity and result export actions never target the compared original.

#### Scenario: Large or incomplete series
- **WHEN** a batch contains many or incomplete results
- **THEN** initial series mounting is limited to twelve actual images with explicit access to more and incomplete tasks retain their status.

#### Scenario: New creative task
- **WHEN** no product image or result is selected
- **THEN** the welcome screen offers existing upload and workspaces without requesting remote example imagery or storing fake results.
