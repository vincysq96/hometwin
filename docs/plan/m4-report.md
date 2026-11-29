# M4 report — Styles

Date: 2026-11-29 · Status: **feature complete and verified end to end** (all M4 items of the
brief: 7 declarative styles, applied to a variant, side-by-side comparison, screenshot and GLB
export). GitHub CI still not executed (no remote). **Accepted by the product owner on 2026-11-29; work continues with M5.** M3 was accepted with its category target
recorded as not met (decision of 2026-11-29).

## What was built

| Area | Delivered |
|---|---|
| Styles (data) | `packages/catalog/styles.json`: Scandinavian, Industrial, Minimal, Classic, Japandi, Mid-century, Rustic. Each declares furniture style tags (most typical first), a floor and a wet-room floor (kitchen, bathroom, laundry), a wall finish and lighting. Validated at build time and again in the browser; adding a style needs no code |
| Materials | 15 finishes: 10 CC0 Poly Haven textures (light laminate, oak, herringbone parquet, dark planks, worn concrete, large grey tiles, floor tiles, stone tiles, red brick, white plaster) pinned by URL + SHA-256 + authors + real tile size; 512 px WebP, 8–58 KiB each; colour shown before loading **measured** from the texture by the build. Plus 5 paint colours |
| Apply a style | `planStyle` (pure) + `applyStyle` (one undoable command) in editor-core: finishes for every room floor and wall, optional furniture swaps (same category and placement, best style tag, closest width/height). Positions, rotations, ids and rooms never change; locked pieces are untouched; a label typed by the user survives |
| Editor | "Styles" panel: style picker with floor/wall swatches, "also swap furniture" option, live summary ("will change 2 floors, 8 walls and 1 piece"), Apply. The editor's 3D view renders finishes at real scale and the style's lighting |
| Compare | `/homes/:id/compare`: two variants side by side (any pair, from the toolbar's "Compare and export"), read-only, cameras linked (switchable), style shown per side |
| Export | Per side: PNG screenshot and GLB (three.js GLTFExporter, loaded on demand). The GLB's root node carries the style and a credits list (every model and material used with licence, authors and source). Everything happens in the browser; nothing is uploaded |
| Docs | ADR 0015 (styles, materials, comparison, export; deviation from ADR 0012: Poly Haven textures instead of ambientCG); threat model v0.5 (T11 catalogue/texture tampering, I11 data in exports); texture credits in THIRD_PARTY_LICENSES; README, CHANGELOG |

## How to try it

```sh
make catalog            # downloads and verifies the textures too (once)
make dev                # http://localhost:5173 → open a home
```

In the editor: "Duplicate variant", then in "Styles" pick a style and click "Apply". Then
"Compare and export" shows the original and the styled copy side by side, with PNG and GLB
buttons under each view.

## Verification actually performed (Windows 11, i5-1135G7, Docker Desktop)

| Check | Result |
|---|---|
| catalogue (materials, styles, parser) | 31 passed, 99 % lines |
| editor-core | 76 passed (5 new for styles), 99 % lines |
| Web unit (Vitest) | 117 passed (Styles panel, compare page, export, camera link, surfaces), 95.7 % lines / 86.5 % branches |
| scene-schema TS / Python | 37 / 39 passed |
| API and worker | unchanged in M4 (no Python changes); last full run at the end of M3: 110 and 48 passed |
| ESLint, Prettier, tsc strict, ruff, mypy strict, compose-volume check | clean |
| Bundle budget | initial chunk 132.5 kB brotli (budget 135; M3 132.0). Compare page, viewer and GLTFExporter are separate on-demand chunks |
| Catalogue build | 28 models, 15 materials, 7 styles; textures verified by SHA-256; glTF-Validator: no errors |
| E2E dev stack (Playwright, 9 tests) | 9 passed. New M4 test: furnished home → duplicate variant → apply Industrial (summary checked) → autosave → compare → a11y check → PNG download (real render, 181 kB) → GLB download (877 kB, `glTF` header, style and CC0 credits in the metadata, > 8 meshes). In the first full run the perf probe failed once on a visibility timeout right after the M3 test's first model load; it passed alone and in the following full run. Cause not confirmed (most likely CPU load) |
| E2E production-like stack (read-only containers, strict CSP) | all 9 passed, including the M4 flow: textures, compare page and both exports work under the strict CSP |

I also looked at the comparison screenshot from the e2e run: brick walls, concrete floor and the
swapped sofa on the left, the unstyled original on the right. The first version used a low camera
that hid floors and furniture behind the walls; the viewer now opens with a steep three-quarter
view.

## Quality in numbers

No AI in M4. The number that matters is **how much of a room a style can restyle with today's
catalogue** (28 models). Share of catalogue models that are already in the style or have a
replacement of the same category in it:

| Style | Already in style | Swappable | No model in that category | Restylable |
|---|---|---|---|---|
| Japandi | 11 | 12 | 5 | 82 % |
| Scandinavian | 9 | 13 | 6 | 79 % |
| Industrial | 12 | 10 | 6 | 79 % |
| Rustic | 13 | 8 | 7 | 75 % |
| Minimal | 7 | 8 | 13 | 54 % |
| Classic | 7 | 8 | 13 | 54 % |
| Mid-century | 9 | 6 | 13 | 54 % |

Finishes and lighting apply to every room and wall whatever the catalogue. Pieces without a model
in the style stay as they are, and the panel says how many pieces will change before you apply.
More models per style (beds, desks, shelves) is catalogue work, not code.

## Known limitations

- Furniture coverage per style as above (28 models).
- The 2D plan does not show finishes; ceilings are not rendered (ceiling finishes are kept but
  unused).
- Diffuse textures only (no normal/roughness maps): flat at close range, by choice (download size).
- One style per variant; no per-room style or manual finish picker yet (the schema supports
  per-surface assignments, so a picker is UI work only).
- GLB exports re-encode textures as PNG, so they are bigger than the catalogue files.
- Screenshots are taken at the on-screen size of the view (no custom resolution).
- Carried over: M2 and M3 accuracy targets, polling instead of SSE in the photo panel, account
  export/deletion, Keycloak production mode, CI never run on GitHub, GPU frame rate not measured.

## Technical debt

| Item | Plan |
|---|---|
| Finish picker per surface | Small UI on top of the existing assignments |
| Plan view finishes | Fill rooms with the material's measured colour |
| Perf probe failed once under load | Watch in M5's performance work; give the probe its own idle wait |
| Textures without normal maps | Revisit with KTX2 (ADR 0012 debt) in M5 |

## Decisions (ADRs)

[0015](../adr/0015-styles-materials-and-export.md) (new). Choices worth your review:
- **Seven styles** from the catalogue's style tags; **Poly Haven** textures instead of ambientCG.
- **Furniture swaps are optional** and on by default; positions never change.
- **Client-side export only** (no server rendering), credits embedded in the GLB.

## Proposal for M5 (hardening and release v0.1)

Per the brief: ASVS L2 review, baseline penetration test (OWASP ZAP in CI), performance
optimisation, accessibility audit, complete documentation, release with SBOM.

1. **Security**: ASVS L2 checklist mapped to the threat model with evidence per item; OWASP ZAP
   baseline against the production-like stack in CI (failing on medium+); account export and
   deletion (GDPR, open since M1); Keycloak production mode; photo retention period.
2. **Performance**: measure the 6-room/80-item scene on the reference GPU (60 fps target, open since
   M1); instancing for repeated models; KTX2 textures if the toolchain allows.
3. **Accessibility**: full axe audit plus keyboard-only and screen-reader passes of every flow;
   fix and document.
4. **Release**: first GitHub CI run (needs a remote), CycloneDX SBOMs (npm + Python + images),
   signed images, v0.1 release notes; docs: install, operations, backup/restore, user guide.
