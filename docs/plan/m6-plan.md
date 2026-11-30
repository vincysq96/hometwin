# M6 plan — Attics, exposed beams, skylights, irregular rooms (scene schema v2)

Status: accepted (2026-11-30). Product owner decisions: **multi-floor editor and stairs included**;
attic figures (area with height ≥ 1.50 m, average height, volume) shown **as information**, no
compliance check; **no recognition from photos** in M6 (manual and text input only).

## Requirements

1. Attic rooms (*mansarde*): sloped ceilings, walls whose height varies along their length.
2. Exposed beams (*travi a vista*): ridge beam, rafters, horizontal beams.
3. Skylights (*lucernari*, e.g. roof windows) in sloped or flat ceilings.
4. Non-rectangular rooms: L/U shapes, angled walls, any polygon.

## What v0.1 can and cannot do

| | v0.1 |
|---|---|
| Room outline | Already any polygon (3–256 points) in the schema; plan, 3D, area and finishes handle it. **No tool creates one** (text and photos make rectangles) |
| Ceiling | One `ceilingHeight` per room; ceilings are not rendered |
| Walls | One `height` per wall (constant) |
| Openings | Doors, windows, passages in walls only |
| Floors | Schema: up to 50; editor: first floor only; no stairs |

## Design (scene schema v2)

**Ceiling as planes.** Each room gets a `ceiling`: a list of planes; the ceiling height at a
point is the lowest plane there (`h(x,z) = min_i(a_i·x + b_i·z + c_i)`). This covers every case
with one rule, and the editor offers presets that generate the planes:

| Preset | Parameters |
|---|---|
| Flat | height |
| Single slope (*a una falda*) | low height, high height, direction (which wall is low) |
| Gable (*a due falde*) | eave height, ridge height, ridge direction and position |
| Hip / custom | planes edited directly (advanced) |

The knee wall (*muretto*) is the eave height on the outer wall; extra planes can only lower the
ceiling (e.g. a flat collar-tie ceiling under a steep gable). Migration v1 → v2: `ceilingHeight`
becomes one flat plane, automatically and losslessly (the migration framework exists since M0).

**Walls follow the ceiling.** A wall's top is the ceiling of the room(s) it bounds (the higher one
for walls between two rooms): the 3D wall is an extruded polygon whose top can be sloped or have a
peak (gable walls). `Wall.height` remains for walls not touching a room. Openings are checked
against the real height at their position.

**Beams.** `room.beams[]`: 3D segments (start/end in plan plus heights) with a rectangular section
and a material (the M4 wood materials). Generators: ridge beam, rafters every N cm along the
slope, horizontal tie beams. They are drawn in 2D as dashed lines and count for clearance checks.

**Skylights.** `room.skylights[]`: position in plan, width × length, lying on the ceiling plane at
that point; standard roof-window sizes offered (e.g. 55×78, 66×118, 78×98, 78×118, 114×118 cm).
Rendered as glass openings in the ceiling, listed in exports.

**Irregular rooms.**
- Draw a room point by point (with snapping to walls and right angles), or select a closed loop of
  walls and "make room".
- Edit the outline's vertices (drag, add, remove) with walls updated accordingly.
- From text: L and U shapes, e.g. `soggiorno a L 6x5, rientro 2x2 a nord-est`.

**3D views.** Ceilings rendered (hidden in the top-down view, visible in orbit views from below and
in walk mode), sloped walls, beams, skylights; same in compare view, screenshots and GLB export.

**Useful checks for attics.**
- Furniture taller than the ceiling at its position is flagged, like collisions today.
- Room info shows floor area, **area where height ≥ 1.50 m**, average height and volume (the figures
  Italian rules on habitable attics refer to; shown as information, not as a compliance check).

## Out of scope for M6 (unless you decide otherwise)

- Measuring sloped ceilings, beams or irregular shapes **from photos** (room from photos stays
  rectangular with a flat ceiling; the user then edits it).
- Curved walls.

## Floors and stairs (included, decision of 2026-11-30)

An attic is almost always an upper floor. Supporting it properly needs the multi-floor editor
(floor selector, add/duplicate floor, floors stacked in 3D) and **stairs** (straight, L, U and
spiral, generated from rise and tread, with the stairwell cut in the floor above). Included in M6.

## Verification plan

- Unit tests: plane intersection, wall top profiles, area ≥ 1.50 m and volume against hand-computed
  cases, v1 → v2 migration on every existing fixture, validators.
- Visual: fixed-camera screenshots of reference rooms (gable attic with beams and two skylights,
  L-shaped living room, two floors with a U stair) reviewed by eye and checked as e2e baselines.
- E2E: build an attic with beams and a skylight, an L room from text, apply a style, export GLB.
- Bundle budget kept (new 3D geometry code lives in the lazy 3D chunk).
- ADR 0017 for schema v2.
