## ADDED Requirements

### Requirement: Native Nano Banana 3 controls
The client SHALL expose optional background and upscale controls only for the matching Tuzi Google generateContent binding and reject unsupported requests before submission.

#### Scenario: Upscaling without a prompt
- **WHEN** a single source is supplied with UPSCALE and no size or prompt
- **THEN** the client requests 2K with no aspect ratio

#### Scenario: Original profile unavailable
- **WHEN** a saved controlled request resolves to a different profile
- **THEN** the client stops before generation

#### Scenario: Multiple final images
- **WHEN** the response contains several image parts including repeats
- **THEN** the canvas receives each final image in input order without replacing the source, ignoring thought parts and explanatory text
