# M7 report — Dollhouse 3D look and a new web design

Date: 2026-12-05 · Status: **built and unit-verified locally; end-to-end not run (Docker Desktop
would not start on the reference machine)**. Plan: [m7-plan.md](m7-plan.md) (accepted
2026-12-05 with four decisions: both themes with a switch, real-time only, CC0 textures, visual
work plus the floor slab). The prototype was approved the same day and rolled out to the whole
app.

## What was built

| Requirement | Delivered |
|---|---|
| 3D in the style of the reference image | Cut-away "dollhouse" in every 3D view (editor, demo, compare, PNG and GLB export): walls cut at 0.9 / 1.2 / 1.6 m or whole, dark caps on every cut edge, slab under every floor, 0.40 m plinth, window frames, mullions, glass and sills, door frames and leaves; image-based light, AgX tone mapping, sun with soft shadows, ambient occlusion (GTAO), round studio floor; isometric and perspective cameras ([ADR 0018](../adr/0018-dollhouse-3d-look-and-render-quality.md)) |
| Real-time only (decision) | Quality levels Fast / Balanced / High, Auto picked from the GPU; remembered in the browser |
| CC0 textures (decision) | Roughness and normal maps added to the 10 textured materials, pinned by SHA-256 in `catalog.lock.json` and downloaded at build time like the colour maps (not committed: same files and licence, smaller repository) |
| Floor slab (decision) | Slab and plinth in 3D, including the footing under exterior walls |
| Very modern UI and UX | Design tokens, light "studio" and dark "glass" themes with a switch (System by default), Inter and Lucide self-hosted, translucent panels with an opaque fallback, canvas-first editor with floating toolbar and hideable panels, command palette (Ctrl/Cmd+K), entrance animations off with reduced motion ([ADR 0019](../adr/0019-web-design-system-and-app-shell.md)) |
| Homes and first run | Gallery cards with an isometric SVG drawing of each home's ground floor, empty state, three-step skippable tour shown once; the public demo became a full-window furnished showcase with a room list |

## Verification actually performed (Windows 11, i5-1135G7, Iris Xe)

| Check | Result |
|---|---|
| Web unit | 162 passed (28 new: builders, framing, render preferences, look controls, theme, palette, shell, isometric drawing, tour). Coverage 83.1 % lines / 78.5 % branches (was 87.9 / 81.4: the new WebGL stage and meshes are covered by their pure builders, not by jsdom) |
| Catalogue | 33 passed (maps: path checks, maps without a texture rejected) |
| editor-core / scene-schema TS | 123 / 46 passed (unchanged) |
| Lint, format, tsc strict | clean |
| Bundle budget | initial 133.7 / 135 kB; 3D engine 263.8 / 270 kB (see ADR 0018: three.js was not measured before; the budget now measures all of it); editor 27.3 / 55 kB |
| Visual check (browser pane, Vite dev server) | demo in both themes, palette, look controls and the top bar: reviewed by eye during the prototype and after the roll-out; the editor needs the API and is part of the e2e still to run |
| E2E dev stack, axe in both themes, `perf` per quality level | **not run**: Docker Desktop 4.56 crashes on start on this machine (it cannot remove stale Unix socket files under `AppData\Local\Docker\run` and `AppData\Local\docker-secrets-engine`; a Windows restart usually clears them). The homes gallery with real homes and the editor with a saved home therefore have not been seen in a browser yet |
| API, worker, Python | not touched in M7, not re-run |

## Known limits and open points

- PNG export renders without the occlusion pass (shadows and light are the same).
- The first-run tour and thumbnail are verified by unit tests only until the e2e run.
- Contrast of the glass surfaces is checked against the opaque panel colour by design; axe has
  not yet been run on the new pages.
- Moved to M8 (decision of 2026-12-05): opening height under slopes, draw-room snapping, stair
  climbing in walk mode.

## To close M7

1. Restart Windows (or repair Docker Desktop), then run the e2e suite with axe in both themes
   and `perf`.
2. Look at the homes gallery and the editor with a real home in both themes.
