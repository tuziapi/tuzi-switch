# Muse Video 2.0 validation

## Local synthetic validation (2026-12-24)

- Fixed web source: `ljquan/opentu` `develop` commit `be5812d1e4041c8fd7152e00d34178fa3d691ded`, feature commit `bce3b9cfe2e54ffaf220547421488b2a3ff9d3bd`.
- The desktop adapter was merged into the existing account-bound provider routing, task queue and local media cache. Tests use synthetic responses and credentials only.
- Muse request and delivery contract: 73 tests passed.
- Combined Muse, provider discovery, MCP, task recovery and preference tests: 208 tests passed.
- Root `tsc --noEmit -p tsconfig.json`: passed.
- Creative package production build: passed. Existing Sass deprecation, CSS export and chunk-splitting warnings remain.
- OpenSpec strict validation: passed.
- No real provider call, paid generation, provider account permission check, desktop native UI test or production service verification was performed.

## Data and rollout compatibility

The API repository documents no schema change, new database field, migration or historical backfill for Muse 2.0. Desktop persistence reuses existing task identity and optional result metadata. Muse-only transient media references are excluded from reusable preferences. Older tasks without optional duration, size, or task-ID metadata continue to load through existing optional fields.

Release requires the API service and every submit, poll, settlement and content-download node to run a compatible version before enabling the model. The API repository's test-environment evidence does not establish production availability. Real account permissions, provider charges, final billing, cross-user source access and production node rollout remain unverified and must be checked in an authorized release environment.
