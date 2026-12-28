## Context
Canvas edits and crop controls can fire faster than a display frame. IndexedDB stores each full board record, so overlapping writes waste serialization and disk work.

## Goals / Non-Goals
- Goals: bound sidebar state updates to animation frames; avoid unnecessary same-size canvas reallocations; allow one active board write plus one latest pending snapshot.
- Non-Goals: rewrite the canvas editor, defer paid-task intent persistence, change board schemas, or change user-visible controls.

## Decisions
- Keep final sidebar width synchronous at pointer-up and restore prior width on cancellation.
- Assign canvas dimensions only when they differ; drawing already paints the complete opaque preview surface each time.
- Each storage caller resolves only after the write containing its revision succeeds. Callers covered by one coalesced latest snapshot share its result. Failures reject callers and leave the workspace service's unsaved marker intact for retry.
- Drain queued writes before board deletion or bulk clear.

## Risks / Trade-offs
- A latest-snapshot queue can hide intermediate board states, but only the newest complete snapshot is needed for recovery. All waiting callers remain pending until that snapshot is durable.
- Canvas elements must continue to be supplied immutably by Plait; the queue snapshots the board shell and retains the existing element tree reference.

## Migration Plan
No migration. Revert the local change if interaction or persistence regression tests fail.

## Open Questions
None.
