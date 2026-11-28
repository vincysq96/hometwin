# 0003 — Units and coordinate system

- Status: accepted
- Date: 2026-11-28

## Decision

- **Units**: metres everywhere (schema, API, editor, ML output). Angles in radians.
- **Axes**: right-handed, **Y up** (three.js / glTF convention). The floor plan lives on the XZ
  plane; a plan point is `{x, z}`. Seen from above (+Y looking down), +X points right and +Z points
  towards the viewer's bottom edge of the screen.
- **Floors**: `elevation` is the Y of the floor's finished surface.
- **Walls**: segment `start → end` on the plan, `thickness` centred on the segment, `height` from the
  floor elevation.
- **Openings**: `offset` = distance along the wall from `start` to the opening's near edge;
  `sillHeight` from the floor (0 for doors).
- **Furniture**: `position` = centre of the *bottom* face of the bounding box in world coordinates;
  `rotationY` = yaw around +Y (three.js convention: a positive yaw turns +X towards −Z);
  `dimensions` = real size (x width, y height, z depth) of the asset at scale 1; `scale` relative to
  it. Full 3D rotation is not needed in v1 (furniture stands on floors or hangs on walls); a schema
  migration will add a quaternion if required.
- **Rooms**: simple polygons on XZ; winding not significant (consumers normalise).

## Consequences

Conversions are explicit and unit-tested (e.g. `wallBoxes`, `roomShapePoints` in
`apps/web/src/features/viewer/walls.ts`). glTF assets import without axis conversion.
