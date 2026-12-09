# M10 plan — M6 debt, pieces on furniture, roof, and the new furniture in photos

Date: 2026-12-06 · Status: **accepted** (2026-12-06), **built** — see [m10-report.md](m10-report.md). The product owner asked for the M6 debt
and the detection of the M9 furniture in photos, plus three extras: pieces standing on other
furniture, a roof from the attic ceilings, and Italian names for pieces accepted from photos.
The detector learns **all** the new categories; any category that misses its target is left
out of the prompt and reported.

## Where we are

| Item | Today |
|---|---|
| Openings under a sloped ceiling | The wall top follows the slope in 3D, but an opening can be taller than the wall where it stands: integrity checks the wall's nominal height only, Properties clamps to it |
| Drawing a room | Corners snap to the grid only; no snapping to existing walls, corners or right angles (the wall tool has the same limits) |
| Walk mode | Eye height fixed on the active floor; stairs are walked through; floors above never appear |
| Pieces on furniture | Every piece stands on the floor or at its catalogue mounting height; a lamp put on a table sinks into it (no collision, since M9, only because heights overlap) |
| Roof | None: attics show their sloped ceilings from inside, the top of the house is open |
| Pieces from photos | Labelled with the English catalogue name |
| Detector | 12 floor categories (M3); the 14 M9 categories are not in the prompt |

## Proposal

### 1. Openings under slopes (M6 debt)

- `wallTopAt(wall, rooms, offset)`: lowest wall top across an opening's width, from the existing
  wall-top profile.
- Integrity: `opening-above-ceiling` warning when sill + height exceeds the wall top under the
  opening (editor-core, because it needs the rooms' ceilings; the schema check stays nominal).
- Properties: height and sill are clamped to the wall top at the opening's position, and the
  limit is shown; moving an opening along the wall clamps it too.

### 2. Snapping when drawing rooms and walls (M6 debt)

`snapDraftPoint(p, ctx)`, used by the room and wall tools, in this order within 0.25 m:
existing corners and wall ends; the previous corner's horizontal or vertical (right angles,
also to the first corner when closing); a point on an existing wall; then the grid. A guide
line shows the snap. Hold Alt to place freely.

### 3. Climbing stairs in walk mode (M6 debt)

`groundAt(scene, floorId, p)`: the floor's elevation, or the top of the stair step under `p`
when on a stair footprint. The walker follows it smoothly (eye height above it), and when the
camera reaches the upper floor (above its elevation minus 0.3 m, outside the stair) the active
floor switches so that floor's rooms appear; walking down does the reverse. Walls stop the
walker (0.25 m from a wall, except through a door).

### 4. Pieces on furniture (extra)

`supportUnder(item, others, catalog)`: when a piece is dropped or moved so that its centre lies
on top of a lower piece whose top is between 0.3 and 1.3 m and is large enough (the piece's
footprint fits within its top plus 5 cm), it rises to that top. Moving it off brings it back to
the floor or to its mounting height. Height stays editable in Properties. Collisions already
accept pieces stacked in height. No schema change (the position's y is already stored).

### 5. Roof (extra)

For every room on the top floor of its stack with a sloped ceiling, a roof slab follows each
ceiling plane on the outside: thickness 0.25 m, 0.3 m overhang beyond the outer walls, gable
ends closed by the wall tops. Flat-ceiling rooms on the top floor get no roof (shown as now).
The roof is drawn in 3D only at "Full height" (the dollhouse cut would hide it anyway), in the
editor, demo, compare and GLB export. Pure geometry in editor-core, tested.

### 6. Italian names from photos (extra)

Pieces accepted from photos take `assetName(asset, language)` as their label, as pieces added
from the catalogue do since M9.

### 7. The new furniture in photos

- Prompt phrases and typical sizes for the M9 categories (kitchen, appliance, sanitary, basin,
  shower, bathtub, wardrobe, dresser, entryway, media, rug, lamp, plant, radiator), with
  look-alikes (wardrobe/cabinet, dresser/nightstand, appliance/kitchen) and mounting heights
  (wall units, radiators, televisions are placed at their height, not on the floor).
- Synthetic dataset: a new profile with kitchens, bathrooms and bedrooms furnished from the
  M9 catalogue (train f00–f23, held-out f24–f47), rendered by the product's renderer.
- Targets fixed on the train split before the held-out run: for each new category with at
  least 5 pieces, oracle recall ≥ 0.6; overall oracle precision ≥ 0.80 and recall ≥ 0.80 on
  the M3 profile must still hold (no regression of the old categories). A new category below
  its target on train is dropped from the prompt before held-out.

## Out of scope

- Sloped ceilings measured from photos; curved walls; real lights.
- Stacking more than one level (a vase on a lamp on a table).
- Roof tiles or materials beyond a plain roof colour.

## Targets

| What | Target | How |
|---|---|---|
| Openings | no opening above the ceiling can be created from Properties; warning on existing ones | unit + component tests |
| Snapping | room corners snap to corners, walls, right angles; Alt disables | unit tests on `snapDraftPoint` + component test |
| Stairs | walking a stair goes up step by step and the upper floor appears at the top | unit tests on `groundAt` and the floor switch |
| Stacking | lamp on nightstand, TV on TV unit rise to the top; off it back to the floor | unit tests |
| Roof | roof planes cover every sloped attic room, 0.3 m overhang, closed gables | unit tests + browser check |
| Detector | targets above, held-out run once | `evaluate_furniture.py` |
| Quality gates | lint, types, coverage, bundle budgets | CI scripts |

## Steps

1. Openings under slopes. 2. Snapping. 3. Stairs in walk mode. 4. Stacking. 5. Roof.
6. Italian names. 7. Detector: phrases, dataset, targets on train, held-out. 8. Browser check,
docs (ADR 0022, user guide), M10 report.
