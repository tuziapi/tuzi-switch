# Change: Refactor creative interaction hot paths

## Why
Rapid sidebar resizing, repeated photo crop redraws, and rapid canvas edits currently schedule avoidable React renders, canvas backing-store resets, or full-board IndexedDB writes.

## What Changes
- Limit sidebar drag state updates to one per animation frame and flush the final value on pointer completion.
- Reuse ID-photo preview canvas dimensions when output size is unchanged.
- Coalesce pending full-board storage snapshots per board while retaining durable completion, failure, deletion, and clear semantics.
- Preserve existing workbench data formats and model/API contracts.

## Impact
- Affected specs: creative workspace persistence and interaction behavior (the embedded upstream package has no canonical specs directory).
- Affected code: desktop creative sidebar, ID-photo rendering, and Drawnix workspace storage.
- No schema or user data migration.
