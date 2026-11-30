# M6 report — Attics, exposed beams, skylights, any room shape, floors and stairs

Date: 2026-11-30 · Status: **done and verified locally, accepted 2026-11-30**. Plan:
[m6-plan.md](m6-plan.md) (accepted 2026-11-30 with three decisions: multi-floor editor and stairs
included; attic figures as information; no recognition from photos).

## What was built

| Requirement | Delivered |
|---|---|
| Attic rooms, walls of variable height | Ceiling = set of planes (lowest wins), presets flat / single slope / gable / custom. Walls follow the ceiling of the rooms they bound: knee walls under the eaves, peaks on the gable ends, steps where two rooms meet. Attic figures: floor area, area with height ≥ 1.50 m, average height, volume, exact (clipped polygons, no sampling) |
| Exposed beams | Rafters along the slope (split where the slope changes), ridge beam, beams east–west or north–south; spacing and section; dashed in the plan, wooden boxes in 3D |
| Skylights | Standard roof-window sizes (55×78 … 114×118 cm), lying in the ceiling plane; glass and a hole in the ceiling in 3D; warnings when outside the room or crossing the ridge |
| Non-rectangular rooms | Draw a room corner by corner; drag, add and remove corners (shared corners move together, walls and openings follow); L and U rooms from Italian or English text |
| Floors and stairs (decision 2026-11-30) | Floor list (add, duplicate, rename, change height, delete with confirmation), plan and 3D per floor; stairs straight / L / U / spiral with riser, tread and comfort checks and a suggested number of risers; placed inside a room; stairwell cut in the floor above automatically |
| Clearance | Furniture taller than the ceiling above it is flagged like a collision |
| Data | Scene schema v2 with automatic, lossless v1 → v2 migration in TypeScript and Python; the API stores v2; furniture height measured from its own floor ([ADR 0017](../adr/0017-scene-schema-v2-attics-floors-stairs.md)) |

## Verification actually performed (Windows 11, i5-1135G7, Iris Xe, Docker Desktop)

| Check | Result |
|---|---|
| API (unit + Testcontainers) | 114 passed, coverage 92 % (new: v1 documents stored migrated, v2 round-trips byte-identical) |
| Worker | 53 passed, coverage 95 % |
| scene-schema Python / TS | 47 / 46 passed (v1 → v2 migration on every fixture, 4 valid and 21 invalid fixtures, 7 new) |
| editor-core | 123 passed, 97.5 % lines / 86.1 % branches (ceiling geometry and attic figures checked against hand calculations: gable 6×6, eave 1.0, ridge 3.4 → average 2.20 m, volume 79.2 m³, 28.5 m² ≥ 1.50 m) |
| Catalogue | 31 passed |
| Web unit | 134 passed, 87.9 % lines / 81.4 % branches (was 95.7 / 86.4: the new 3D meshes need WebGL and are covered by e2e and the visual check, their geometry builders by unit tests) |
| Lint, format, tsc strict, mypy strict, ruff, compose-volume check, codegen drift | clean, no drift |
| Bundle budget | initial 133.6 / 135 kB, 3D engine 48.5 / 210 kB, editor 45.8 / 55 kB (M6 strings ship with the editor chunk) |
| E2E dev stack | 14 tests (new: M6 acceptance: L room from text, drawn room, attic with gable, rafters and skylight, second floor, stair, saved v2 document identical after reload, 3D view without console errors). Full run: 13 passed, 1 failed (`perf`, a visibility timeout after 7 minutes of suite); `perf` passed when re-run alone |
| E2E production-like stack, ZAP | not re-run for M6 |

Visual check (screenshots of a two-floor home built by the e2e test, reviewed by eye): the L room
and a drawn triangle room on the ground floor with a straight stair inside the L; the attic plan
with dashed rafters, the skylight and the stairwell; the attic in 3D with knee walls, gable peaks,
rafters following the slopes and the stairwell open above the stair. Two problems found this way
and fixed: room names were hidden under stair and skylight symbols; the first stair placement ran
outside the house (now placed inside a room, turned to fit, unit-tested).

## Known limitations

- No recognition from photos for any M6 element (decision): rooms from photos stay rectangular
  with a flat ceiling.
- Draw-room snaps to the grid only (not to existing walls or right angles); no "make room from a
  loop of walls". No curved walls.
- The slab between floors is not modelled (a 0.25 m gap by default); there is no roof outside the
  ceilings. Seen from above, the floors above hide the ones below in the viewer (the editor shows
  the active floor and those below it).
- A stairwell crossing a room boundary is not cut from that floor; beams do not count for the
  clearance check; openings are not yet checked against the real wall height under a slope.
- Walk mode stays on the active floor (no climbing the stairs).
- The `perf` e2e test timed out once at the end of the full suite on this laptop (passes alone).
- Visual baselines are screenshots reviewed by eye, not pixel-compared in CI (WebGL output differs
  between machines).

## Technical debt

| Item | Plan |
|---|---|
| Check openings against the sloped wall top | Integrity warning plus a clamp in the opening editor |
| Snapping for draw-room (walls, right angles) | Reuse the wall snapping of the wall tool |
| Floor slab and roof | Optional slab thickness per floor; roof from the attic ceilings |
| Stair climbing in walk mode | Follow the step heights under the camera |

## Decisions (ADRs)

[0017](../adr/0017-scene-schema-v2-attics-floors-stairs.md) (new): schema v2, ceilings as planes,
beams, skylights, stairs and stairwells, furniture height per floor, migration, attic figures as
information, no photo recognition in M6.

## Next

- M6 is on the `feat/m6-attics-floors-stairs` branch, up to date with `main`; merging its pull request lets CI run on it.
- v0.1.0 is released (2026-11-30). After the merge, release-please proposes v0.2.0 with M6.
- Proposal for M7: the debt above (opening clamp, draw-room snapping, slab and roof, stair
  climbing), then sloped ceilings from photos if wanted.
