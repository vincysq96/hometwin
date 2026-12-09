# 0021 — Parametric furniture catalogue

- Status: accepted
- Date: 2026-12-06

## Context

M9 asks for the furniture of a whole home: kitchen units and appliances, sanitaryware, showers,
a corner bathtub, wardrobes, a gaming chair, a French window and more
([m9-plan.md](../plan/m9-plan.md)). The catalogue so far comes only from Poly Haven (ADR 0012),
whose CC0 library has no kitchen units, appliances, sanitaryware, showers, tubs, wardrobes or
office chairs (checked against its API). The product owner chose **parametric models generated
by the project** for what Poly Haven lacks.

## Decisions

1. **Pieces generated at build time from code in the repository**
   (`packages/catalog/src/procedural/`): a small modelling kit (chamfered boxes, cylinders,
   lathes, convex prisms, transforms that keep the winding right when mirrored), PBR materials
   and finishes, and 20 generators with options. A source entry has `"source": "procedural"`,
   a `generator` and `params` (`width`, `height`, `depth` in metres plus options); the build
   validates the params, generates a glTF document and sends it through the same pipeline as a
   downloaded model (centre, LOD1, meshopt, glTF-Validator, thumbnail). Nothing binary is stored.
2. **Own work, CC0.** Generated pieces are dedicated to the public domain like the rest of the
   catalogue (authors "HomeTwin contributors", source URL = the generator folder), so exported
   GLB files stay freely shareable.
3. **Conventions checked by tests and by the build**: front on +Z, back flush at −Z, bottom at
   y = 0, centred on X; the bounding box equals the declared size within 1 mm (the build fails
   otherwise); no texture, one primitive per material, transparent glass with alpha blending.
4. **Catalogue metadata**: `elevation` (mounting height in metres; wall units 1.45 m, hoods
   1.55 m), `group` (what a piece can be swapped for in a style change; default the category;
   kitchen units use one group per module, e.g. `kitchen-base-60`) and `names.it` (Italian name,
   shown and searched when the app is in Italian). All optional, validated by `parseCatalog`.
5. **Collisions need vertical overlap.** Two pieces collide only if their footprints and their
   height ranges overlap; pieces thinner than 3 cm (rugs) never collide. Wall units above base
   units and a hood above a hob are allowed.
6. **Kitchen runs**: after a wall snap, a piece with the same rotation and its back on the same
   line within 2 cm snaps flush to a neighbour less than 10 cm away.
7. **French window without a schema change**: a window whose sill is below 5 cm is drawn as a
   French window (threshold, two leaves in 3D, two leaf arcs in plan). The text parser
   recognises *portafinestra* and builds 1.2 × 2.2 m with sill 0.
8. **Metals below full metalness** (0.5–0.7): under the soft studio light a fully metallic
   surface reflects a dark surround and reads as black.

## Consequences

- 152 generated assets (16 kitchen modules × 4 finishes, hoods, appliances, sanitaryware, beds,
  wardrobes, sofas, chairs, desks, lamps, rugs…), LOD0 at most 30 KiB each; the whole catalogue
  is 190 assets, 21.7 MiB.
- Generated pieces look clean but plain (no textures, no fabric detail); Poly Haven models stay
  for character pieces.
- Sizes are fixed per asset (standard widths); a configurable size in the editor would need the
  generators in the browser and is left for later.
- The room-photo detector does not know the new categories yet (M10).
