# M10 report — M6 debt, roofs, pieces on furniture, new detections

Date: 2026-12-09 · Status: **built and verified: unit, API integration and end-to-end tests
pass (end-to-end on the production-like stack); detector measured (held-out run once)**. Plan:
[m10-plan.md](m10-plan.md) (accepted 2026-12-06: M6 debt plus three extras — pieces on
furniture, a roof from the attic slopes, Italian names for pieces from photos — and every new
detector category). Design: [ADR 0022](../adr/0022-m10-editor-debt-roofs-and-new-detections.md).

## What was built

| Requested | Delivered |
|---|---|
| Openings under a slope (M6 debt) | Adding or editing a door or window clamps it 5 cm under the lowest wall top across its width (height first, then sill); Properties shows the limit, and an opening left above a ceiling lowered later gets a warning with **Fit under the ceiling** |
| Snapping when drawing (M6 debt) | Room and wall tools catch corners and wall ends, the first corner (to close), right angles through the previous or first corner, the line of an existing wall, then the grid; dashed guides and a ring show it; Alt places freely |
| Climbing stairs (M6 debt) | Walk mode follows the steps and landings, blocks rises above 40 cm, switches floor at the top and bottom of a stair (the floor list follows); walls stop the walker except across doors, passages and French windows, with sliding along walls |
| Pieces on furniture (extra) | A piece dragged onto a larger floor piece with a top between 0.3 and 1.3 m rests on it; dragged off, it returns to the floor; one level |
| Roof (extra) | One slab per ceiling plane over sloped rooms with nothing above: 25 cm thick, 30 cm beyond the walls, on the slope; shown with whole walls in editor, viewer, compare and GLB |
| Italian names from photos (extra) | Pieces accepted from photos take the catalogue name in the app's language; wall pieces go to their catalogue mounting height |
| Detector: all new categories | 18 detector categories added (feeding 14 catalogue categories, with mounting heights for wall units, hoods, televisions and radiators); measured on a new synthetic profile; those below target are not proposed (below) |

No scene-schema change.

## Detector evaluation

New synthetic profile **home** (`generate.py --profile home`, seed 13): 64 rooms (kitchens,
bathrooms, bedrooms, living rooms) furnished with the M9 catalogue, 256 photos rendered by the
product's renderer. Train h00–h31, held-out h32–h63. Targets fixed in
`targets-home.json` before the first measurement: recall ≥ 0.6 for each new category with at
least 5 pieces; oracle precision and recall ≥ 0.80 still on the M3 profile.

Tuning, on train only: five phrases changed; kitchen rows split into 60 cm units; wall pieces
not merged with the pieces under them. With the categories that stayed below target in the
prompt, the old categories fell below target on M3 (recall 0.66 when their detections were
simply dropped), so they were removed from the prompt; that pushed fridges, washers and toilets
below target, and their detections are dropped. Final prompt: the 12 M3 categories plus
wardrobe, chest of drawers, bathtub, coat rack, floor lamp, radiator.

**Held-out, run once.** A first attempt crashed on the first photo (the detector encoded the
full prompt while labelling with the reduced one; the training runs did not see it because
their detections came from the cache) and produced no figures; fixed, covered by a test that
runs the real model, then run.

| | Train (oracle) | Held-out (oracle) | Held-out (pipeline) |
|---|---|---|---|
| Home: pieces true / predicted | 206 / 93 | 211 / 99 | 211 / 99 |
| Home: precision | 0.85 | 0.90 | 0.83 |
| Home: recall (all pieces, incl. those not proposed) | 0.38 | 0.42 | 0.39 |
| Home: exact category / family, on matches | 17 % / 28 % | 18 % / 24 % | 20 % / 26 % |
| M3 profile: precision | 0.85 | **0.87** | 0.72 |
| M3 profile: recall | 0.82 | **0.84** | 0.69 |
| M3 profile: exact category / family | 54 % / 67 % | 48 % / 61 % | 41 % / 57 % |
| M3 profile, M3 prompt (M3 report) | — | 0.87 / 0.85, 58 % / 78 % | 0.71 / 0.71, 51 % / 70 % |

| New category (≥ 5 pieces) | Train recall | Held-out recall | Target 0.6 |
|---|---|---|---|
| Chest of drawers | 8/8 | 8/8 | met |
| Radiator | 13/16 | 12/16 | met (but see below) |
| Wardrobe | 6/8 | 4/8 | **not met** |
| Floor lamp | 0/3 (not judged) | 1/6 | **not met** |
| Bathtub, coat rack | 2/3, 1/4 (not judged) | 1/2, 1/4 (not judged) | — |
| Kitchen, appliance, toilet, basin, shower, TV unit, rug, plant | below on train: not proposed | — | — |

Recall here means a proposal of any category within 1 m. Read with the category accuracy:
**most radiators are proposed as coat racks** (12 of 16 held-out radiators), and nightstands
are often read as desks or chests of drawers. On the M3 rooms precision and recall hold, but
exact-category accuracy drops from 58 % to 48 % (family 78 % → 61 %): the longer prompt
confuses the old categories more. The user still picks the model for every piece before it is
added.

## Targets

| What | Target | Result |
|---|---|---|
| Openings | none above the ceiling from Properties; warning on existing ones | unit tests (clamp, sill, unknown wall, flat ceiling) + component test (warning, fit) ✓ |
| Snapping | corners, walls, right angles; Alt off | unit tests on `snapDraftPoint` + component test drawing a room against an existing one ✓ |
| Stairs | walking a stair goes up and the upper floor appears at the top | unit tests on `groundAt`, `walkStep` (climb, descend, blocked rise, walls, doors) ✓; not walked in the browser |
| Stacking | lamp on nightstand, TV on TV unit; back to the floor off it | unit tests ✓; drag uses them (component tests on drag pass); not tried in the browser |
| Roof | every sloped attic room, 0.3 m overhang, closed slabs | unit + component tests; browser on the two-floor attic sample: roof at full height, hidden with the 1.2 m cut ✓ |
| Detector | new categories ≥ 0.6 on held-out; M3 ≥ 0.80 / 0.80 | M3 0.87 / 0.84 ✓; chests and radiators ✓, wardrobes 0.50 and lamps 0.17 ✗; 8 catalogue categories not proposed |
| Quality gates | lint, types, coverage, bundle budgets | clean; budgets 134.3 / 263.8 / 30.3 kB of 135 / 270 / 55 ✓ |

## Changes from the plan

- **Fewer detected categories than planned**: 8 catalogue categories are not proposed from
  photos (ADR 0022 §6). Kitchens fail mostly because the detector sees a run as one "desk".
- **Category accuracy on the old rooms regressed** (above); the plan's no-regression target was
  on precision and recall only, which hold.
- **Held-out crash** before any measurement (above).
- **`make eval-home`** added; the generated dataset is git-ignored like the others.

## Verification actually performed (Windows 11, i5-1135G7)

| Check | Result |
|---|---|
| editor-core | 198 passed (28 new); coverage 97.4 % statements / 86.5 % branches |
| Web unit | 193 passed (4 new: opening limit and fit, drawing snaps, roof solids, Italian names); coverage 90.3 / 82.3 / 85.5 / 91.6 |
| Worker | 83 passed (8 new: wall-mounted placement, category consistency, run splitting, merge by height, prompt selection, real-model prompt/label check); ruff, format, mypy clean |
| Detector | train and held-out figures above (`out-home/results-*.json`, `out-furniture/results-*-m10.json`) |
| Browser | editor on the v2 two-floor attic sample (API mocked in Playwright, no Docker): roof at full height, gone with the 1.2 m cut, no page errors |
| Lint, format, tsc strict | clean |
| Bundle budgets | within limits |
| API integration | 119 passed against Postgres and Valkey (Testcontainers), none skipped; coverage 91.8 %. Scene schema 47 passed (100 %) |
| End-to-end, production-like stack (`compose.prod.yaml`, Caddy, real GPU via `E2E_GPU=1`) | **14 of 14 passed**: sign-in, M1, photos, furniture, M4 styles and compare, M6 attic and stair, axe in light and dark, keyboard only, reflow at 320 px. Perf (6 rooms, 80 items): editor ready 1.0–5.1 s, all models 4.7–8.3 s, 33–35 fps on Iris Xe headless (M5: 0.9 s, 60 fps headed, before the M7 shadows and occlusion) |
| End-to-end, dev stack (SwiftShader) | 12 of 14: compare and perf time out with CPU rendering (1 fps) and the unbundled dev server in Docker on Windows (1–3 s per module); both pass on the GPU |

## Found by the first end-to-end run since M7, and fixed

The end-to-end suite had not run since M6 (Docker). Running it found real problems, now fixed
and covered by tests:

- **Self-conflict when saving**: an edit made while a save was in flight started a second save
  with the old version; the server answered 412 and the editor said the home had been changed
  elsewhere. Saves are now serialised per editor (unit test reproduces the race).
- **Home gallery (M7) slowed everything**: it downloaded and validated every home's geometry at
  once for the thumbnails (with 144 homes, ~45 s of queued requests, delaying "New home" and the
  editor). Thumbnails now load when their card scrolls into view and are cancelled when the page
  is left.
- **Reflow at 320 px (WCAG 1.4.10)**: the M7 top bar overflowed by 108 px; it now wraps.
- **Target size (WCAG 2.5.8)**: the "Room / Wall / Furniture" disclosure was 22.5 px high; now 24.
- Specs updated for M7–M9 (tour dismissed for returning users, draw points outside the floating
  panels, exact "Add floor" next to "Add Floor lamp"); assertions wait 15 s for the dev stack.

## Known limits

- From photos: no kitchen units, appliances, toilets, basins, showers, TV units, rugs or plants;
  radiators come out as coat racks; wardrobes found half the time.
- Walking up stairs and stacking checked by tests only, not by hand in the browser.
- The roof is plain and only over sloped ceilings; stacking is one level.

## Next

To decide: a stronger detector (larger model or fine-tuning on the synthetic homes) for kitchens
and bathrooms, or the room type as a prior (a kitchen's long low box is a kitchen run).
