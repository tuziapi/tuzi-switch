## 1. Model contract

- [x] 1.1 Add `muse-video-2.0` to video model types and static model catalog.
- [x] 1.2 Add duration, 720p resolution and ratio parameter definitions.
- [x] 1.3 Add reference media and continuation parameter descriptions.

## 2. Request and routing

- [x] 2.1 Implement Muse 2.0 JSON request construction and validation.
- [x] 2.2 Map image/video/audio media and previous task references to the upstream contract.
- [x] 2.3 Reuse `/videos` polling and `/content` download without changing existing models.
- [x] 2.4 Ensure runtime discovery and provider bindings select the Muse 2.0 contract.

## 3. Verification and release readiness

- [x] 3.1 Add unit tests for valid requests, boundaries, invalid media and continuation IDs.
- [x] 3.2 Add routing and recovery regression tests.
- [x] 3.3 Run affected package tests, typecheck and production build.
- [ ] 3.4 Perform isolated real-provider smoke checks against ePhone in an authorized release environment. This local task intentionally uses synthetic responses only.
- [x] 3.5 Document any environment or backend prerequisites for release.

- [ ] 3.6 Verify a real result in the native desktop canvas and persistence after restart in an authorized release environment.
- [x] 3.7 Add authenticated original-provider content retrieval and synthetic GET-only cache recovery coverage.
- [ ] 3.8 Run a full baseline comparison and independent review before release.
