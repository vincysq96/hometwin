# 0018 — Dollhouse 3D look and render quality levels

- Status: accepted
- Date: 2026-12-05
- Supersedes parts of: 0015 (lighting of the styled viewer)

## Context

The product owner asked for 3D views in the style of a reference image: an isometric "dollhouse"
cut-away of the home, warm and realistic (M7, 2026-12-05). The decisions were real-time
rendering only (no path-traced photo render) and real CC0 textures. The views run on laptops
with integrated GPUs (the reference machine has an Intel Iris Xe).

## Decisions

1. **One look for every 3D view.** The editor's 3D view, the viewer behind the demo and the
   compare page (and so its PNG and GLB export) all use the same builders
   (`FloorStructure` with a `look`) and the same `Studio` (light, shadows, floor, occlusion).
2. **Dollhouse cut.** The active floor's walls are clipped at 0.9, 1.2 (default) or 1.6 m, or
   left whole. A dark cap (3 cm) lies on every top edge of the clipped walls, sloped edges
   included. When walls are cut, ceilings, beams and skylights are hidden. The floors below the
   active one stay whole (the slab above closes them). Walk mode never cuts.
3. **Slab and plinth.** Every floor gets a slab: the room outlines extruded down plus a footing
   under every wall, so the outer half of exterior walls is supported. The lowest floor stands
   on a 0.40 m plinth, upper floors on a 0.25 m slab (the default gap between floors from M6).
4. **Openings.** Windows get a frame, a mullion when wider than 1 m, glass and a sill; doors a
   frame and a closed leaf; passages a frame. The parts above the cut are clipped too.
5. **Light from three.js only, no new rendering library.** Image-based light from three's
   `RoomEnvironment` (generated in code: no HDR file, no CDN, the CSP is unchanged), AgX tone
   mapping, one sun with PCF shadows fitted to the home, a hemisphere fill, a round studio floor
   that fades into the backdrop, and ground-truth ambient occlusion (`GTAOPass`) through
   three's `EffectComposer`.
6. **Quality levels.** Fast (no shadows, no occlusion), Balanced (2048 px shadows, occlusion,
   pixel ratio up to 1.5) and High (4096 px shadows, pixel ratio up to 2). "Auto" picks one from
   the GPU name the browser reports (software renderers → Fast, integrated GPUs → Balanced,
   others → High). The choice and the cut height are user preferences kept in the browser
   (`localStorage`), shared by every view.
7. **Textures.** The catalogue pipeline (ADR 0012/0015) keeps downloading CC0 textures from Poly
   Haven at build time, pinned by SHA-256 in `catalog.lock.json`. M7 adds the roughness and
   OpenGL normal maps of each texture (normal maps stored lossless). Image files are not
   committed: the decision of 2026-12-05 asked for real CC0 textures "in the repository"; pinning
   them gives the same files and licence with a smaller repository.
8. **Backdrop follows the theme** (ADR 0019): light grey in the studio theme, near-black in the
   glass theme.

## Consequences

- Bundle budgets: until M6 the "3D engine" budget (210 kB) matched only the R3F chunk
  (48.5 kB measured); three.js itself landed in unnamed chunks that no budget measured. The
  build now puts the 3D stack in two stable chunks (`three`, and `react-three-fiber` with drei
  and the post-processing passes) and the budget measures both: 270 kB brotli, 263.7 kB
  measured, of which about 40 kB is new in M7 (occlusion pass, effect composer, room
  environment). The editor budget (55 kB) now covers its page, its scene and the shared studio
  code (27.3 kB measured; the glTF loader moved into the engine chunks). The initial bundle stays
  under 135 kB (133.7 kB).
- The look costs GPU time: on the reference laptop the editor stays interactive at Balanced;
  Fast restores the M6 cost. The `perf` e2e keeps measuring the default.
- PNG export renders a fresh frame without the occlusion pass (the composer draws to the screen
  only); shadows and light are the same.
- GLB export now contains the slab, caps and frames (they are part of the home group).
- The preview page used to judge the direction (`/design-preview`) was removed after the roll-out;
  the public demo became the full-window showcase.
