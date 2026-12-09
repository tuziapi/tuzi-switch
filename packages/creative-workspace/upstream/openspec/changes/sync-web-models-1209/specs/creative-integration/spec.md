## ADDED Requirements
### Requirement: Incremental media model integration
The desktop SHALL support the pinned web model contracts while preserving existing native transport, source ownership and task state.

#### Scenario: New model request
- **WHEN** a configured provider offers Nano Banana 3, FLUX 3.1 or Wan 2.7 / Pro
- **THEN** model-specific controls, request shapes and validation are used, and no credentials are sent to output CDNs.

#### Scenario: Existing data
- **WHEN** an old project, task or provider configuration is loaded
- **THEN** saved model choices and credentials remain unchanged, missing canvas count defaults to one and new parameters remain optional.

#### Scenario: Video delivery retry
- **WHEN** a completed Seedance 2.5 task needs content recovery
- **THEN** bounded content GET requests retain Range, Content-Range and ETag through both native transports, with cancellation, and do not submit a second paid generation.

#### Scenario: Desktop parameter constraints
- **WHEN** a Wan Pro task has a reference image or an ecommerce Nano Banana 3 task restores 8K
- **THEN** Wan Pro 4K is unavailable for editing and the Nano Banana 3 request retains 8K.
