# M9 report — The furniture of a whole home

Date: 2026-12-06 · Status: **built, unit-verified, catalogue built and every thumbnail rendered;
checked in the browser on the demo home; API and end-to-end tests not run (Docker Desktop still
does not start on the reference machine)**. Plan: [m9-plan.md](m9-plan.md) (accepted
2026-12-06: parametric models, all four extra groups, M9 = furniture, M6 debt moved to M10).
Design: [ADR 0021](../adr/0021-parametric-furniture-catalogue.md).

## What was built

| Requested | Delivered |
|---|---|
| Tables, kitchen table | Kitchen tables 120 and dining tables 180 in several finishes, round tables 100; Poly Haven wooden tables |
| Kitchen, kitchen units, oven unit | 16 kitchen modules × 4 finishes (white, oak, anthracite, cream): base 45/60/90, drawers 60, sink 80/120 with tap, hob 60/90, corner 90, dishwasher 60, wall units 60/90 at 1.45 m, oven column with two ovens, fridge column, pantry, island 180 with worktop; 4 hoods at 1.55 m |
| Fridge, washing machine | Combi fridge, American fridge, dishwasher, washer, dryer, washer-dryer column |
| Kitchen and bathroom sinks, toilet, shower, corner bathtub | Kitchen sink units; pedestal basin, vanity units 60/80 in 3 finishes; floor and wall-hung toilet, bidet; corner, alcove and walk-in showers with glass; a straight bathtub and a corner (quarter-circle) bathtub; towel radiator |
| Wooden sofa, coffee table | Painted wooden sofa (Poly Haven, already there); 3-seat and corner sofas; dark wooden low table and small wooden table (Poly Haven) |
| Desk, kitchen chairs, gaming chair | Desks 120/140 (the 140 with a drawer pedestal); kitchen chairs in 4 finishes, high-back painted chair, bar stool; gaming and office swivel chairs |
| Bed | Single, double and king beds (oak, white, fabric) with mattress and pillows |
| French window | "Add French window" (1.2 × 2.2 m, sill 0), *portafinestra* in room descriptions, type switch in Properties; threshold and two glazed leaves in 3D, window line with two leaf arcs in the plan |
| "And the others common in a home" | Wardrobes (hinged, sliding), chests, dressers, shoe cabinet, coat stand, TV units, television, bookcases, rugs (rectangular, round), floor and table lamps, radiators, cabinets, potted plants |

Every piece has an Italian name, shown and searched when the app is in Italian. 14 new
categories. The demo home now has an oak kitchen run with wall units and hood, and a rug.

## Targets

| What | Target | Result |
|---|---|---|
| Pieces | every requested piece present, ≥ 80 new assets | **162 new** (152 generated + 10 Poly Haven), 190 in all ✓ |
| Size | every generated piece within 1 mm of its declared size | build check and unit tests pass for all 152 ✓ |
| Validity | 0 glTF-Validator errors | 0 errors; 170 warnings, all generated-tangent warnings on Poly Haven models, 0 on generated pieces ✓ |
| Weight | generated LOD0 ≤ 80 KiB; catalogue ≤ 40 MiB | largest 30.2 KiB (`dresser-120-cream`); 21.7 MiB ✓ |
| Orientation | front +Z, back flush at −Z, bottom at 0 | unit tests on every generator; thumbnails checked by eye ✓ |
| Collisions | wall over base, rug under table: none; overlapping bases: collision | unit tests ✓; demo kitchen has no collision on new pieces ✓ |
| Swap | swaps keep the unit type | group tests over all kitchen modules ✓ |
| French window | added, edited, drawn in 2D and 3D | unit + component tests ✓; GLB export uses the same 3D parts |
| Rendering | every new piece renders and has a thumbnail | 190 thumbnails rendered and inspected; demo checked in the browser ✓ |
| Quality gates | lint, types, coverage, bundle budgets | clean; budgets 134.2 / 263.8 / 28 kB of 135 / 270 / 55 ✓ |

## Changes from the plan

- **One Poly Haven table dropped**: `modern_coffee_table_02` imports with black, broken
  materials, so the "second modern coffee table" is not in the catalogue; the dark wooden low
  table and the generated pieces cover the need.
- **Metals toned down** (ADR 0021 §8): fully metallic steel and chrome looked black under the
  studio light; metalness is now 0.5–0.7.
- **Bug fixed on the way**: a *portafinestra* in a room description used to get a 0.9 m sill.
- **Pre-existing lint error fixed** in `apps/web/vite.config.ts` (path separator class in the
  chunking regex now matches both `/` and `\`); chunks and budgets unchanged.

## Verification actually performed (Windows 11, i5-1135G7)

| Check | Result |
|---|---|
| Catalog | 222 passed (173 for the generators and the kit: bounds, orientation, materials, params, glTF validity of every piece; plus sources, Italian names, groups, elevations); coverage 99.4 % statements / 91.7 % branches |
| editor-core | 170 passed (14 new: collisions in height, rugs, kitchen-run snapping, swap groups, Italian labels, French window parse and build); coverage 97.4 / 86.2 |
| Web unit | 189 passed (8 new: mounting heights, Italian catalogue, French window in Properties, plan and 3D, demo kitchen); coverage 90.1 / 82.0 / 85.2 / 91.4 |
| Catalogue build | 190 assets, 0 validator errors, size check passed; 190 thumbnails |
| Browser | `/demo` at 1600 × 1000: kitchen run, wall units and hood at height, rug, no console errors except the API being down (502, expected without Docker) |
| Lint, format, tsc strict | clean |
| Bundle budgets | within limits |
| API integration, end-to-end | **not run** (Docker); worker and API code unchanged in M9 |

## Known limits

- The room-photo detector does not know the new categories (kitchen units, appliances, bathroom
  pieces): M10, with an evaluation set.
- No stacking: a table lamp stands on the floor; the TV is a wall-mounted piece.
- Pieces accepted from photos keep their English label.
- Generated pieces have fixed standard sizes and plain materials (no textures).

## Next

M10: the M6 debt (opening height under slopes, draw-room snapping, stair climbing) and the
detector's new categories.
