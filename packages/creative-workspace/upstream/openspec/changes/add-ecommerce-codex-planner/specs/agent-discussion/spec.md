## ADDED Requirements
### Requirement: Explicit ecommerce planning source
The system SHALL allow supplier or local Codex planning with actual available models and no silent fallback.
#### Scenario: Local planning fails
- **WHEN** a local request fails after a completed batch
- **THEN** completed drafts remain and no supplier request is submitted automatically
### Requirement: Bounded ecommerce schema
The native bridge SHALL select a fixed ecommerce schema by purpose while retaining discussion as the default.
#### Scenario: Existing caller
- **WHEN** a request omits purpose
- **THEN** the discussion schema and six-image limit remain unchanged
#### Scenario: Product and style references
- **WHEN** nine originals and three style references are supplied
- **THEN** all twelve are submitted in order within the aggregate image bound or a clear error is shown; no image is silently dropped
