# 0009 — Editor state: framework-free core, command pattern, Zustand adapter

- Status: accepted
- Date: 2026-11-29

## Context

The editor manipulates a scene (geometry + variant layout) from a 2D plan, a 3D view, a property
panel and the keyboard. It needs unlimited undo/redo, snapping, collision feedback and autosave, and
the brief forbids business logic in React components. Everything must be easy to test.

## Decision

1. **`packages/editor-core`** — pure TypeScript, no React/three/DOM imports (enforced by an ESLint
   `no-restricted-imports` rule). It contains:
   - geometry (vectors, polygons, wall/room/opening maths), OBB collision with SAT, snapping;
   - **commands**: `Command = { label, mergeKey?, run(scene, ctx) → scene }`, pure functions over
     immutable `HomeScene` values (structural sharing). Every user action is a command;
   - **history**: unlimited undo/redo implemented with **snapshots** (memento): because scenes are
     immutable, storing the previous scene costs only the changed branches, and undo can never
     drift from redo the way hand-written inverses can. Consecutive commands with the same
     `mergeKey` (one drag) coalesce into one undo step; `sealMerge` ends the gesture;
   - **validation** through `@hometwin/scene-schema` after each command (invalid results are
     rejected with the issue message, never stored — a 200-step randomised test asserts this);
   - deterministic ids through an injected id generator (tests use a counter).
2. **Web adapter** — a vanilla Zustand store (one per editing session) holds `{ history, selection, saveState, persisted, collisions }` and exposes
   `dispatch(command)`, `undo()`, `redo()`. Components read selectors and dispatch commands; they do
   not mutate scene data.
3. **Persistence** — autosave debounced (1.5 s) via `PUT` with `If-Match`; a 412 moves the store to
   a `conflict` state that offers "reload theirs" or "overwrite with mine" (explicit, never silent).

## Consequences

- Core logic is unit-tested at ≥ 90 % without a browser; components are tested with Testing Library;
  flows with Playwright.
- Immutable updates cost allocations; fine at the target size (6 rooms, 80 items).
