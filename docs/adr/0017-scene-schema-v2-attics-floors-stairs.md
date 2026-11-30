# 0017 — Scene schema v2: ceilings as planes, beams, skylights, floors and stairs

- Status: accepted
- Date: 2026-11-30
- Supersedes parts of: 0002 (schema v1 is frozen; v2 is current), 0003 (furniture height)

## Context

M6 asks for attic rooms (walls of variable height), exposed beams, skylights and rooms that are not
rectangles. An attic is almost always an upper floor, so the product owner also included the
multi-floor editor and stairs (2026-11-30). Schema v1 has one `ceilingHeight` per room, one
`height` per wall and no stairs. Room outlines were already polygons in v1.

## Decisions

1. **Schema v2 is derived from the frozen v1** by `packages/scene-schema/schema/make-v2.py`, so the
   differences stay explicit and reviewable. v1 stays in the repository for migration and tests.
2. **A ceiling is a set of planes.** `room.ceiling = { planes: [{a, b, c}], preset }`. The height
   at a plan point is the lowest plane there: `h(x, z) = min(a·x + b·z + c)`. One rule covers flat,
   single-slope, gable, hip and stepped ceilings. `preset` (`flat`, `shed`, `gable`, `custom`)
   records how the editor built the planes so it can edit them again; the planes are the truth.
   There is no separate knee-wall height: the knee wall is the eave height (extra planes can only
   lower a ceiling, never raise it).
3. **Walls follow the ceiling.** A wall's top is the ceiling of the room or rooms it bounds (the
   higher where two rooms meet); `Wall.height` is kept for walls that bound no room. The top profile
   is computed (`wallTopProfile`), not stored, so it cannot drift from the ceiling.
4. **Beams** are 3D segments with a rectangular section (`room.beams[]`, at most 200 per room). The
   editor generates rafters along the slope, a ridge beam, or regular beams; each beam sits with its
   top against the ceiling and is split where the slope changes.
5. **Skylights** (`room.skylights[]`, at most 50): plan centre, width, length along the slope and
   rotation. They lie in the ceiling plane at their centre. Standard roof-window sizes are offered.
6. **Stairs and stairwells.** `floor.stairs[]` (straight, L, U, spiral; 2–40 risers) lead to a
   higher floor (`toFloorId`; same floor or unknown floor is an integrity error).
   `floor.voids[]` are holes in a floor. The stairwell of a stair is a void on the floor above with
   id `<stairId>-void`, regenerated from the stair's footprint whenever stairs or elevations change.
   Other voids are kept as they are.
7. **Furniture height is measured from its own floor** (`position.y` above the floor level; x and z
   stay world coordinates). Variants are stored apart from the geometry, so moving a floor up or
   down must not leave furniture floating in other variants. In v1 every home had one floor at
   elevation 0, so stored v1 values mean the same thing.
8. **Migration v1 → v2** is automatic and lossless, in TypeScript and Python. `ceilingHeight`
   becomes one flat plane with the `flat` preset. Every validator migrates before validating, so
   stored v1 homes keep loading. The API stores the migrated v2 document on the next write.
9. **Attic figures are information, not compliance.** Floor area, area with height ≥ 1.50 m,
   average height and volume are exact (clipped polygons and polygon moments, no sampling). Local
   rules on habitable attics vary, so the UI says these are indicative.
10. **No recognition from photos in M6.** Rooms from photos stay rectangular with a flat ceiling;
    the user then edits them.

## Consequences

- One geometric rule (lowest plane) drives the walls, the ceiling surfaces, the beams, the skylight
  pose, the attic figures and the furniture-ceiling clearance check.
- Older clients cannot read v2 documents. There is one deployment, so web and API move together.
- The 3D views render the ceilings facing down only. From above you still look into the rooms; from
  inside (walk mode, low orbit) you see the ceilings, skylights and beams.
- In the editor's 3D view the floors above the active one are hidden. The viewer, compare view and
  GLB export show every floor.
- Limits: no curved walls. Draw-room snaps to the grid only (not to walls or right angles). The
  slab between floors is not modelled (a 0.25 m gap is left by default). Beams do not take part in
  the clearance check. A stairwell that crosses a room boundary is not cut from either floor.
