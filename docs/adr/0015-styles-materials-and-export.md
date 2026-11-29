# 0015 — Declarative styles, surface materials, comparison and export

- Status: accepted
- Date: 2026-11-29

## Context

M4 asks for at least five declarative styles, applied to a variant, a side-by-side comparison and
export as screenshot and GLB. The scene schema (v1) already reserved `variant.styleId` and
`variant.materials` (finish per room floor, ceiling or wall), unused until now.

## Decision

**Styles are data, not code.** `packages/catalog/styles.json` declares seven styles
(Scandinavian, Industrial, Minimal, Classic, Japandi, Mid-century, Rustic: the catalogue's style
tags, except "modern", which several styles use as a secondary tag). Each style names:

- catalogue style tags for furniture, most typical first;
- a floor material, and one for wet rooms (kitchen, bathroom, laundry);
- a wall material;
- lighting (sky/ground hemisphere colours and intensity, sun colour and intensity, background).

They are validated by `validateStyles()` in the catalogue build (references must exist and be of
the right kind, colours and intensities in range) and again by `parseCatalog()` in the browser.
Adding a style is an edit to a JSON file, reviewed like any source.

**Materials** (`packages/catalog/materials.sources.json`): 10 CC0 textures from Poly Haven
(woods, parquet, concrete, tiles, stone, brick, plaster) and 5 paint colours. Textures are pinned
in `catalog.lock.json` (URL + SHA-256 + authors + real tile size from the Poly Haven API),
downloaded and verified by the catalogue build, resized to 512 px WebP (8–58 KiB each, ≈ 260 KiB in
total) and rendered at real scale (UVs scaled by tile size). The colour shown in the plan and
before a texture loads is **measured** from the texture by the build. Only the diffuse map is used:
normal/roughness maps would triple the download for little visible gain at this viewing distance.
**Deviation from ADR 0012**, which named ambientCG for materials: Poly Haven textures are equally
CC0 and reuse the existing, tested lock/verify pipeline; ambientCG would add a second API and
licence check for no benefit.

**Applying a style** (`packages/editor-core/src/styles.ts`) is pure and testable:
`planStyle(scene, style, assets, swapFurniture)` computes the new finishes for every room and wall
and, optionally, model swaps; `applyStyle(plan)` is **one undoable command**. Swaps keep the
category and placement, pick the earliest matching style tag, then the closest width and height
(the ranking used for furniture from photos in M3); position, rotation, id and room never change,
locked pieces are never touched, and a label typed by the user survives. Ceiling finishes are kept
(no ceilings are rendered yet). The UI encourages applying a style to a duplicated variant.

**Comparison**: route `/homes/:id/compare?a=&b=` renders two read-only views (`StyledViewer`,
lazy-loaded) with linked cameras (a small publish/subscribe link with echo suppression; can be
switched off). The viewer uses full-detail models, so screenshots and exports match.

**Export**, client-side only, nothing leaves the browser except as a download:
- PNG: the viewer renders with `preserveDrawingBuffer` and `canvas.toBlob`.
- GLB: three.js `GLTFExporter` (MIT, part of three), loaded on demand. The root node's `extras`
  carry the style and a **credits list** (every catalogue model and material used, with licence,
  authors and source URL), so an exported file documents its own provenance.

## Consequences

- The style engine is a data file plus ~150 lines of pure code with unit tests; new styles need
  no code change.
- Swaps depend on catalogue coverage: with 28 models, some categories have no model in a style
  (the panel says how many pieces will change before applying).
- GLB exports re-encode textures as PNG (GLTFExporter), so files are larger than the source
  catalogue: 0.88 MB for the e2e home (two rooms, one sofa); larger with more pieces.
- The 2D plan does not show finishes yet; the 3D views and exports do.
