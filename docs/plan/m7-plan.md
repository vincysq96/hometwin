# M7 plan — Modern 3D look and a new UI

Status: accepted (2026-12-05). Product owner decisions: **light "studio" and dark "glass" themes
with a switch**; **real-time rendering only** (no photo render); **CC0 textures bundled**; scope
**visual only plus the floor slab** (the rest of the M6 debt moves to M8).

## Requirements (product owner, 2026-12-05)

1. 3D views in a modern style like the reference image the product owner supplied: an isometric
   "dollhouse" cut-away of the home, warm and realistic.
2. A very modern UI and UX for the whole web app.

The reference is a commercial product's marketing image: we take the **style** only. No image,
model, texture or name from it goes into the repository.

## What the reference shows, and where we are

| Element of the reference | HomeTwin today (v0.1 + M6) |
|---|---|
| Cut-away walls with a thick dark cap on top, so you look into every room | Full-height walls, same colour as the wall finish on top; the camera looks over them |
| The house stands on a slab with dark sides, on a soft studio backdrop | Rooms float on a flat background colour; no slab (M6 debt) |
| Soft shadows and ambient occlusion in the corners, under the furniture | One sun, no shadows, no occlusion |
| Warm, even studio light with reflections | Hemisphere light + one sun, no environment light, default tone mapping |
| Realistic materials (wood grain, fabric, stone) | Flat colours and simple procedural finishes (M5) |
| Windows with frames and glass, doors with frames | Openings are holes in the wall |
| Narrow-angle, almost isometric camera | Perspective 45°, three-quarter view |

## Proposal: 3D

All of it runs in the browser with three.js, which we already ship. No cloud rendering.

1. **Dollhouse cut.** Walls are cut at an adjustable height (default 1.2 m above the floor, "full
   height" as an option) with a dark cap on the cut face. In the editor the walls facing the camera
   can drop automatically. Walk mode keeps full-height walls.
2. **Slab and plinth.** Each floor gets a slab (thickness per floor, default 0.25 m: this closes the
   M6 gap) and the ground floor stands on a plinth with dark sides.
3. **Studio set.** Light backdrop with a soft gradient, a shadow-catching ground, camera presets
   "isometric" (narrow lens, 30°) and "perspective".
4. **Light.** Image-based light generated in code (three's `RoomEnvironment`, no file to download),
   a sun with soft shadows, filmic tone mapping (AgX), ambient occlusion (three's own GTAO pass, no
   new library).
5. **Materials.** Physically based materials with real textures (wood, tiles, stone, plaster,
   fabric) for the finishes and the furniture fabrics. Source: see decision 3.
6. **Openings.** Window frames, glass and sills; door frames and leaves (open or closed).
7. **Quality levels.** "Fast" (today's cost), "Balanced" (shadows + occlusion) and "High"
   (higher shadow resolution, more samples). The app picks one from the GPU and frame rate and the
   user can change it. Thumbnails and the GLB export use "High".

## Proposal: UI and UX

1. **Canvas first.** The 3D or plan fills the window; panels float over it, can collapse, and
   remember their state. One slim top bar (home name, floor, view, save state, share, account).
2. **Visual language.** New design tokens: neutral palette with one accent colour, large radius,
   soft layered shadows, translucent panels with blur (with an opaque fallback when the user asks
   for less transparency, and AA contrast kept in both themes), a variable font self-hosted (Inter,
   SIL Open Font License; no font CDN, the CSP stays as it is), consistent icon set (Lucide, ISC
   licence, only the icons we use).
3. **Light and dark theme**, following the system, with a switch.
4. **Command palette** (Ctrl/Cmd+K): every action and every room, piece of furniture and floor by
   name, plus "describe a room" text input.
5. **Motion.** Short transitions between plan and 3D, panels and pages (CSS and the View
   Transitions API, no animation library), turned off with reduced motion.
6. **Homes page** as a gallery with large 3D thumbnails in the new style; empty states that guide
   the first home.
7. **Onboarding**: a three-step first-run tour, skippable.
8. **Touch and tablet**: bigger targets, two-finger orbit and pan in 3D.

Accessibility stays at WCAG 2.2 AA (axe in e2e), keyboard-first, and the bundle budgets stay
(initial 135 kB, editor 55 kB; textures and the font are not JavaScript and load on demand).

## How we work

1. **Prototype first.** A preview page in the app (`/design-preview`, dev only) with the new 3D
   style on the demo home and the new UI shell. The product owner looks at it and accepts the
   direction before anything is rolled out.
2. Then the roll-out: 3D look in the editor, viewer, compare view, thumbnails and export; new UI on
   every page.
3. Tests: unit tests for the new geometry (cut, caps, slab, frames) and tokens; e2e and axe on
   every page in both themes; a frame-rate check in the `perf` e2e for each quality level;
   screenshots reviewed by eye, as in M6.
4. ADR 0018 (3D look and render quality levels) and ADR 0019 (design system of the web app).

## Decisions (2026-12-05)

1. **UI**: both themes, light "studio" and dark "glass", following the system, with a switch.
2. **Realism**: real-time only. No path-traced photo render, no new rendering library.
3. **Textures**: CC0 texture sets (Poly Haven / ambientCG) bundled in the repository and served on
   demand; the source and licence of each set are recorded next to it.
4. **Scope**: visual work plus the floor slab. Opening height under slopes, draw-room snapping and
   stair climbing move to M8.

## Prototype (2026-12-05), approved the same day; rolled out (see [m7-report.md](m7-report.md))

`/design-preview` (development builds only; `?home=<id>` shows one of your homes, otherwise the
sample home furnished with catalogue models). What works there:

- 3D: dollhouse cut (0.9 / 1.2 / 1.6 m or full height) with charcoal caps, slab and plinth, window
  frames with glass and sills, door frames and leaves, image-based light from three's
  `RoomEnvironment`, AgX tone mapping, sun with shadows, GTAO ambient occlusion, round studio
  floor, isometric and perspective cameras, quality levels picked from the GPU.
- UI: canvas-first shell with floating translucent panels, light "studio" and dark "glass" themes
  with a switch (system by default), Inter variable font and Lucide icons self-hosted, command
  palette on Ctrl/Cmd+K (themes, quality, camera, cut, floors, rooms), entrance animations
  (off with reduced motion), opaque panels when the system asks for less transparency.
- Tests: builders (cut, caps, slab, frames, quality) and palette, theme and sample unit-tested.

Texture note: the catalogue pipeline already downloads CC0 textures from Poly Haven at build time,
pinned by hash in `catalog.lock.json` (M4). The roll-out extends it with roughness and normal maps
and more sets instead of committing image files to the repository: same textures, same licence,
a smaller repository.

Not yet in the prototype: the new shell on the other pages, onboarding, homes gallery, touch
gestures, the look in the editor, compare view, thumbnails and GLB export.

## Not in M7

Recognition from photos of the new elements; furniture models remade (the catalogue keeps its
models, they get the new lighting and materials); a mobile app.
