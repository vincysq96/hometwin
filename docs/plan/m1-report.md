# M1 report — Manual modelling

Date: 2026-11-29 · Status: **acceptance criterion met locally** (e2e: 3-room home → furnish →
save → reopen identical, on the dev stack and on the hardened production-like stack). GitHub CI
still not executed (no remote).

## What was built

| Area | Delivered |
|---|---|
| `packages/editor-core` (new) | Framework-free editor logic (ESLint forbids React/three imports): commands for rooms, walls, openings, furniture; **snapshot undo/redo** with merge keys for drags; every result validated against the scene schema; wall segmentation around openings; OBB/SAT collisions (doors passable, windows not); grid and wall snapping (back flush to the wall, facing into the room); **text → rooms parser** (Italian/English, decimal commas, cm/m, counts, sides); room builder; layer registry for future plugins (ADR 0014) |
| API | Home **geometry** document and **variants** (layout + style per variant) with ETag/If-Match; server migrates + validates every document with the shared schema (issue codes in RFC 9457 `errors`); **plan = truth**: saving geometry repairs variants that referenced removed rooms/walls; at least one variant per home, max 50; `copyFrom` limited to the same home; ASGI **request body limit** (2 MiB, streamed chunks counted); migration 0002 with backfill |
| `packages/catalog` (new) | 28 CC0 models from Poly Haven, **SHA-256 pinned** in a lockfile; pipeline: dedup/weld → bottom-centre pivot → WebP textures ≤ 1024 px → meshopt → LOD1 (25 %); **measured dimensions checked against published ones (3 %)**; Khronos glTF-Validator; thumbnails rendered by the app's own renderer |
| Web editor | Route `/homes/:id`: synchronised **2D plan (SVG)** and **3D view (R3F)**; rooms from text with live preview/warnings; parametric rectangular rooms; wall drawing tool; doors/windows; catalogue with search/category/style filters; properties panel for every element + keyboard-accessible object list; gizmo (translate on the floor, rotate around Y); orbit/top/walk cameras; LOD; collision highlighting; keyboard shortcuts; **autosave** (debounced) with explicit **conflict resolution**; variants (switch, duplicate) |
| Docs | ADR 0009 (editor state), 0012 (asset pipeline), 0014 (layers); threat model v0.2; architecture (editor diagram); licences incl. per-asset authors |

## How to try it

```sh
make setup            # now also builds the catalogue (network needed once)
make dev              # http://localhost:5173 → sign in → New home → open it
make catalog-thumbnails   # optional, with the dev stack running
make test lint typecheck
make dev-detached && make e2e
make up-prod && make e2e-prod
```

Try in the editor: paste
`soggiorno 5x4 m, altezza 2,70, finestra sulla parete nord larga 1,2 m, porta a est` into
"Describe your rooms", add a sofa from the catalogue, drag it near a wall (it snaps), press `R`,
`Ctrl+Z`, switch the camera to Walk (WASD + mouse).

## Verification actually performed (Windows 11, i5-1135G7 / Iris Xe, Docker Desktop)

| Check | Result |
|---|---|
| ESLint (type-aware, jsx-a11y, react-hooks incl. compiler rules), Prettier, Ruff | ✅ clean |
| tsc strict (7 packages), mypy strict (37 files) | ✅ clean |
| Codegen drift (fixtures, TS/Pydantic models, OpenAPI, client) | ✅ none |
| Compose volume guard (`scripts/check-compose-volumes.mjs`) | ✅ 6/6 packages |
| editor-core: 63 tests | ✅ 99.3 % lines, 88.7 % branches |
| catalog: 22 tests (sources, lockfile, licences, parsing) | ✅ |
| scene-schema TS: 37 · Python: 39 | ✅ 100 % |
| web: 87 tests (store, persistence, shortcuts, viewport, HTTP adapter, panels, full editor with fake API) | ✅ 84.5 % lines, 76.2 % branches (gates 80/75) |
| API: 73 tests (unit + integration on real PostgreSQL/Valkey) | ✅ 92 % |
| worker: 2 tests | ✅ |
| Catalogue build: 28 assets, 10.4 MiB, **0 validator errors** (92 warnings), all within 3 % of published size | ✅ |
| Playwright on dev stack: auth setup, landing a11y, 3D demo, login/logout, **M1 acceptance**, perf probe | ✅ 6/6 |
| Same on the hardened stack (non-root, read-only, strict CSP) — **twice back to back** | ✅ 6/6, 6/6 |
| Bundle budgets (brotli): initial 130.7/135 kB · three+R3F 198.2/210 kB · editor 47.8/55 kB | ✅ |

### Performance (brief: 60 fps, 6 rooms, 80 items, mid-range laptop)

Probe `e2e/perf.spec.ts` seeds exactly that scene through the API.

| Metric | Value | Notes |
|---|---|---|
| Editor interactive (plan + 3D canvas) | 0.6–1.8 s | production build, local stack |
| All models loaded | 2.7–5.5 s | 56 GLB files (LOD0 + LOD1 of 28 models) |
| 3D frame rate, headless Chromium | 1.2–2.1 fps | **SwiftShader = CPU rendering**, a pessimistic lower bound |
| 3D frame rate on the GPU (Iris Xe) | **not measured reliably** | headed browsers cannot start in this sandbox; the app's browser pane was hidden, which throttles `requestAnimationFrame` (an idle page measured 1.2 fps there), so its 30/60 fps readings are discarded |

**The 60 fps target is therefore unverified.** To measure it, run the probe headed on a GPU
machine: `pnpm --filter @hometwin/web exec playwright test e2e/perf.spec.ts --headed`
(results in `apps/web/test-results/perf.json`). Likely optimisations if it falls short are listed
under debt.

## Bugs found by the tests and fixed during M1

1. Parser: decimal commas ("2,70") were split as clause separators; "porta" did not match doors.
2. **Catalogue size checks caught 3 broken source assets**: 2 rotated 90° (published X/Z swapped),
   1 exported at 10× scale; the mirror's facing was caught on the thumbnail contact sheet.
3. FastAPI turns exceptions raised while reading the body into 400: the body limit now truncates
   and replaces the response with 413 (streamed bodies included).
4. **Production CSP blocked model decoding** (meshopt WebAssembly, blob-URL textures) — invisible
   in dev, caught by e2e on the hardened stack; fixed with `'wasm-unsafe-eval'` (Wasm only, no JS
   eval) and `connect-src blob:`.
5. **The strict auth rate limit also covered `/api/auth/session`**, called on every page load:
   a few reloads produced 429s. Now only `/login` and `/callback` use the strict bucket
   (regression test added).
6. The dev web container wrote Linux `node_modules` into new workspace packages on the host;
   volumes added plus a guard script in `make lint`.
7. React: a non-DOM prop spread onto SVG lines (console error caught by e2e); state syncing in
   effects replaced by derived state (react-hooks compiler rules).
8. E2E logged in for every test and tripped Keycloak's brute-force protection: one shared
   authenticated session now (Playwright setup project).

## Known limitations

- Single floor in the UI (schema supports many).
- Walls are edited via the properties panel; dragging wall endpoints in the plan is not implemented.
- Drawn walls do not create rooms automatically (rooms come from text or the rectangle tool).
- Catalogue adds items via buttons; drag-and-drop from the catalogue onto the plan is missing.
- Walk mode has no collision with walls; walls can hide furniture in orbit view (no cutaway).
- Room and furniture labels can overlap in the plan; dimension labels of shared walls overlap.
- Variant rename/delete exist in the API but not in the UI.
- Parser warnings are English only.
- Thumbnails need a running web server (`make catalog-thumbnails`); a fresh production image
  built without them shows placeholders.
- WebP instead of KTX2 textures (ADR 0012).
- Dev web container runs as root (production images are non-root).
- Still open from M0: account export/deletion, Keycloak production mode, CI never run on GitHub.

## Technical debt

| Item | Plan |
|---|---|
| GPU frame rate unverified | Run the perf probe headed on reference hardware; if < 60 fps: instancing for repeated assets, LOD0 textures 512 px, lower DPR while walking, on-demand frames in walk mode |
| Each item clones its model (no GPU instancing) | `InstancedMesh` per asset/material in M5 |
| Initial chunk 130.7 kB brotli (budget 135) | Split i18n resources per language; audit react-router/query weight |
| Editor component coverage relies on mocked 3D | WebGL paths covered only by Playwright |

## Decisions (ADRs)

[0009](../adr/0009-editor-state-and-commands.md) editor state and snapshot undo ·
[0012](../adr/0012-asset-pipeline-and-catalog.md) catalogue and asset pipeline (WebP deviation) ·
[0014](../adr/0014-layers-extension-point.md) layers. Taken as the reversible option and worth
your review: **Poly Haven as the only catalogue source** (Kenney blocks automated downloads),
**assets fetched at build time, not committed**, **snapshots instead of inverse commands**.

## Proposal for M2 (photo + text reconstruction)

1. ADR 0013 first: compare 2–3 open models per stage (monocular depth, room layout, open-vocabulary
   detection/segmentation) on licence of code **and weights**, CPU time, quality; reject NC or
   region-restricted weights.
2. Upload pipeline: limits, magic bytes, re-encode, EXIF/GPS strip, quality scoring with user
   feedback; S3 private bucket with presigned URLs; ClamAV optional.
3. `reconstruction_jobs` table + Celery stages with progress via SSE; idempotent retries.
4. Layout stage producing a proposed geometry in metric scale from one user measurement, with
   parametric fallback from text (already available from M1's parser).
5. Review UI: proposal overlaid on the photos and the plan, accept/edit/reject per element.
6. Synthetic + CC0 photo dataset with ground truth; target mean room-dimension error ≤ 10 %
   (to be confirmed with numbers once the first model runs).
