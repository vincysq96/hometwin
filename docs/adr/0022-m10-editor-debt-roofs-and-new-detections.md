# 0022 — Openings under slopes, drawing snaps, walking stairs, pieces on furniture, roofs, new detections

- Status: accepted
- Date: 2026-12-09

## Context

M10 closes the M6 debt (openings under sloped ceilings, snapping when drawing, climbing stairs in
walk mode) and adds what the product owner asked for on top: pieces standing on other furniture,
a roof from the attic ceilings, Italian names for pieces accepted from photos, and detection of
the M9 furniture in room photos ([m10-plan.md](../plan/m10-plan.md)). None of it changes the
scene schema.

## Decisions

1. **Openings fit under the wall top** (`editor-core/openings.ts`). The wall top already follows
   the ceilings (ADR 0017); the limit for an opening is the lowest point of that top across its
   width, minus 5 cm. `addOpening` and `updateOpening` clamp to it (the height shrinks first, then
   the sill comes down, rounded down to the millimetre), so a slope can never be pierced from the
   editor. Openings left above a ceiling that changed later are reported in Properties with a
   one-click fit; the schema's integrity check stays on the nominal wall height.
2. **Drawing snaps** (`draft-snap.ts`), shared by the room and wall tools, within 25 cm and in
   this order: existing corners and wall ends (and the drawing's first corner, to close it); the
   horizontal or vertical through the previous or first corner; the point of an existing wall
   (on the right-angle line when there is one); the grid for what is left. Guides show the
   right angle, a ring the corner or wall caught. Alt places freely.
3. **Walking** (`walk.ts`) is a pure step function: the ground is the floor or the top of the
   step or landing under the walker; a rise above 40 cm blocks like a wall; stepping off the top
   of a stair switches to the floor it leads to, stepping onto a stair from the floor above
   switches down. Walls stop the walker 20 cm from their face except across doors, passages and
   French windows; moving away from a wall is always allowed; blocked moves slide along the
   wall. The active floor follows the walker, so the floor above appears at the top.
4. **Pieces on furniture** (`stacking.ts`), one level only: a piece dragged so that its whole
   footprint (5 cm overhang allowed) lies on a larger floor piece whose top is between 0.3 and
   1.3 m rests on that top (the position's y); dragged off, it returns to the floor. Pieces with
   a mounting height keep it. Collisions already accept pieces separated in height (ADR 0021).
5. **Roofs** (`roof.ts`): every room with a sloped ceiling and no room of a higher floor above
   its centre gets one slab per ceiling plane, lying on the plane, 25 cm thick, reaching 30 cm
   beyond the outer face of the walls (mitred outline offset, then the plane's region of the
   ceiling). Flat ceilings get none. Drawn in 3D only with whole walls ("Full height", walking,
   lower floors), in the editor, viewer, compare and GLB export.
6. **Detection of the M9 furniture**. A detector category can feed a different catalogue
   category and has a mounting height: base units and wall units ("kitchen cabinet", "wall
   cabinet", "range hood") all propose `kitchen`; "refrigerator" and "washing machine" propose
   `appliance`; "television" proposes `media` at 1.0 m; radiators at 0.12 m. The bottom edge of a
   box is back-projected on the plane at that height instead of the floor. Look-alikes extended
   (wardrobe/cabinet/shelf/fridge, dresser/nightstand/cabinet, kitchen/dresser/washer). The web
   places a piece accepted from photos at its catalogue mounting height and names it in the
   app's language.
   Proposals at mounting heights more than 0.5 m apart are never merged as duplicates (a wall
   unit over a base unit), and a kitchen proposal wider than 0.9 m is split into 60 cm units.
   Tuning on the training half changed five phrases ("kitchen counter", "sink", "shower
   enclosure", "carpet", "houseplant"). Categories still below target on train are left out of
   the prompt (`NOT_IN_PROMPT`: kitchen units, wall units and hoods, basins, showers, TV units
   and televisions, rugs, plants): with them in it the detector reads nightstands and coffee
   tables as kitchen counters, and the old categories fall below target. Removing them changes
   what the detector sees for the rest; fridges, washers and toilets then fall below target too,
   so their detections are dropped (`NOT_DETECTED`). Proposed from photos in M10: wardrobes,
   chests of drawers and radiators (bathtubs, coat stands and floor lamps too, too few on train
   to judge). The rest is added by hand from the catalogue. Definitions, run splitting and
   mounting heights stay in the code so the measurement can be repeated when the detector
   changes.
7. **Measured on a new synthetic profile** ("home": kitchens, bathrooms, bedrooms, living rooms
   furnished with the M9 catalogue, 64 rooms, 256 photos rendered by the product's renderer),
   with targets fixed before the first run, tuning on the first half only, and the second half
   run once. The M3 profile is re-run on its training half to check that the longer prompt does
   not degrade the old categories.

## Consequences

- No schema migration; existing homes open unchanged (an opening already above a slope shows a
  warning until fitted).
- The roof is plain (one colour, no tiles or gutters) and only over sloped ceilings.
- Stacking is one level; a piece raised by hand in Properties is treated as wall-mounted.
- Detection quality per category is in the M10 report. The longer prompt lowers exact-category
  accuracy on the M3 rooms (nightstands read as "chest of drawers"), while precision and recall
  stay above target.
