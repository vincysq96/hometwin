# M3 report — Furniture from photos

Date: 2026-11-29 · Status: **feature complete and verified end to end**; held-out targets:
not all met (Oracle exact category ≥ 60 %). GitHub CI still not executed (no remote).
**Accepted by the product owner on 2026-11-29 with the category target recorded as not met;
work continues with M4.** M2 was accepted with its accuracy target recorded as not met (decision of 2026-11-29).

## What was built

| Area | Delivered |
|---|---|
| Worker stage 4 | Grounding DINO tiny (Apache-2.0, int8 ONNX, CPU), one pass per photo with the 12 catalogue floor categories as prompt. Boxes the width of the image are dropped (floor/wall), class-agnostic NMS, score ≥ 0.25. Each box is placed on the plan with the stage-3 camera: floor contact from the bottom edge, width and height measured at that distance, category refined among look-alikes (sofa/armchair, shelf/cabinet/nightstand, table types) by the measured size. Wall pieces near a wall get their back against it. Duplicates seen in two adjacent photos are merged. Opt-in per room; the model (~200 MB) loads on the first job that asks for it |
| Tokeniser | Prompts are tokenised by a 40-line WordPiece implementation instead of the `tokenizers` package (which pulls `huggingface_hub` and ~15 more packages). A test pins the ids produced by the reference tokenizer |
| Models | Grounding DINO weights and vocabulary added to `models.lock.json`, pinned by SHA-256 **and** by upstream commit; baked into the worker images like the depth model |
| API | `detectFurniture` (boolean, default false) on each room of `POST /homes/{id}/reconstructions`; OpenAPI and typed client regenerated. Results carry a `furniture` list per room: category, position (room frame), rotation, measured size, confidence, source photo, box |
| Web | "Also look for furniture" (on by default, with the time cost in the label). The proposal lists every piece with confidence and photo number; pieces ≥ 50 % start ticked. Each has a model picker: the detected category's models ranked by measured size first, then every other category, so a wrong category is one click to fix. Room and ticked pieces are added as **one undoable command**; positions follow the room size the user confirms. Rooms and pieces from photos are stored with provenance `ai`, `reviewed: true` and their confidence |
| Capture guide | "Turn to your right (clockwise)" after the first wall: placing furniture needs the turning direction (room size did not) |
| Evaluation | Synthetic furniture profile (48 fully furnished rooms, free-standing pieces too, photos turning right; the M2 dataset is byte-for-byte unchanged) and `evaluate_furniture.py` / `make eval-furniture`: precision, recall, category and family accuracy, position and width error, with true poses ("oracle") and with the real pipeline |
| Docs | ADR 0013 updated (stage 4 decision, deviations, algorithm, evaluation); threat model v0.4 (T10 extended to furniture, new D6); licences (Grounding DINO); README, CHANGELOG |

## How to try it

```sh
make setup              # rebuilds the worker image with both models (~300 MB of models, once)
make dev                # http://localhost:5173 → open a home → "Room from photos"
make dev-detached && make eval-furniture   # regenerates, renders and evaluates the furniture set
```

Type e.g. `soggiorno, altezza 3,04`, add one photo per wall (north first, then turning right) and
click "Estimate room". The four photos in `apps/web/e2e/fixtures/furnished-room/` are a ready
example (truth in the README there: armchair, sofa, stool).

## Verification actually performed (Windows 11, i5-1135G7, Docker Desktop)

| Check | Result |
|---|---|
| API tests (unit + Testcontainers) | 110 passed, coverage 91 % (incl. the new `detectFurniture` test) |
| Worker tests (unit + Postgres/SeaweedFS integration + real Grounding DINO on a fixture photo) | 48 passed, coverage 94 % (furniture.py 94 %, job.py 95 %) |
| Scene-schema Python / TS, catalogue | 39 / 37 / 22 passed |
| editor-core | 71 passed; 99 % lines, 88 % branches |
| Web unit (Vitest) | 102 passed; 95.8 % lines / 86 % branches (PhotosPanel 99 %) |
| Ruff, ruff format, mypy strict; ESLint, Prettier, tsc strict | clean |
| Codegen drift (schema types, Pydantic, OpenAPI, client) | none |
| Bundle budget | initial chunk 131.97 kB brotli (budget 135; M2 131.7) |
| Worker image | both models downloaded and SHA-256 verified inside the build, root-owned, read-only path; local datasets/models no longer in the build context |
| E2E dev stack (Playwright, 8 tests) | all passed, including the new M3 test: real upload → depth + detector → 3 pieces proposed for the f32 fixture (sofa preselected at 72 %) → user ticks pieces → room and furniture added → one undo removes all |
| E2E production-like stack (read-only containers, strict CSP) | all 8 passed, including the M3 flow with the read-only worker and both baked-in models |

## Accuracy (held-out rooms f24–f47 only)

Targets were fixed from the training split (f00–f23) **before** the held-out run.

| | Oracle pose | Pipeline (height typed) |
|---|---|---|
| Pieces (true / predicted) | 89 / 87 | 89 / 89 |
| Precision | 0.87 | 0.71 |
| Recall (match within 1 m) | 0.85 | 0.71 |
| Exact category, on matches | 58 % | 51 % |
| Family (seating, storage, tables…), on matches | 78 % | 70 % |
| Position error mean / median | 0.17 / 0.11 m | 0.48 / 0.47 m |
| Width error mean / median | 21 % / 12 % | 24 % / 14 % |
| Orientation within 45° (pieces with a front) | 89 % (n=70) | 83 % (n=59) |
| Catalogue model: right one ranked 1st / in top 3 (right category) | 68 % / 100 % (n=44) | 69 % / 100 % (n=32) |

| Target | Held-out value | |
|---|---|---|
| Oracle precision ≥ 0.80 | 0.87 | met |
| Oracle recall ≥ 0.80 | 0.85 | met |
| Oracle median position ≤ 0.25 m | 0.11 | met |
| Oracle exact category ≥ 60 % | 0.58 | **not met** |
| Pipeline precision ≥ 0.65 | 0.71 | met |
| Pipeline recall ≥ 0.65 | 0.71 | met |
| Pipeline median position ≤ 0.60 m | 0.47 | met |

Recall by category:

| Category | Oracle | Pipeline |
|---|---|---|
| armchair | 12/12 | 10/12 |
| bed | 1/2 | 1/2 |
| cabinet | 7/7 | 5/7 |
| chair | 7/8 | 6/8 |
| coffee-table | 1/1 | 1/1 |
| desk | 3/4 | 3/4 |
| dining-table | 2/4 | 1/4 |
| nightstand | 15/17 | 15/17 |
| shelf | 15/16 | 12/16 |
| side-table | 2/2 | 1/2 |
| sofa | 10/11 | 7/11 |
| stool | 1/5 | 1/5 |

Most frequent category confusions (pipeline, true → proposed): nightstand->side-table (5), cabinet->sofa (4), armchair->chair (2), desk->dining-table (2), shelf->nightstand (2).

What the numbers say:
- **Finding and placing pieces works when the camera pose is right** (oracle column). The
  detector itself is not the bottleneck for the large pieces (sofas, armchairs, shelves).
- **Placement in the real pipeline inherits the M2 room-geometry error**: on the training split
  the estimated camera position is off by a median 0.4 m and the room size by 10–12 %, so pieces
  land about half a metre from where they are. The bearing is accurate (median 1.7°).
- **Small and low pieces** (stools, side and coffee tables, beds seen from the foot end) are found
  less often. **Exact category is the weakest number**: the detector calls most armchairs "sofa"
  and some cabinets "sofa"; size-based refinement doubled exact accuracy on the training split
  (32 → 66 %) and the picker lets the user fix the rest.
- Exact category missed its target (oracle 58 % vs 60 %). Remaining confusions are look-alikes
  the size rule cannot separate (sideboard vs low sofa, nightstand vs side table, lounge armchair
  called "chair"); I did not retune on the held-out rooms. The picker offers every model, so the
  fix is one click for the user.
- Synthetic renders only; real photos (clutter, partial views, lighting) will be worse. No CC0
  real-photo dataset with furniture positions exists that I could use.

Mitigation in the product: nothing is added without the user ticking it; every piece shows its
confidence and source photo; models and positions are editable afterwards like any other piece;
undo removes the room and its pieces in one step.

## Bugs found by tests and fixed during M3

- First tokenizer attempt pulled `tokenizers` + `huggingface_hub` (~15 packages): replaced by our
  WordPiece with reference ids in a test.
- Snapping a rotation of exactly ±180° produced −π or π depending on rounding noise (unit test);
  normalised to π.
- After adding and removing a package with `uv`, the API test environment had lost its dev
  dependencies (integration tests failed to import); re-synced with all groups, lock unchanged.
- **Worker images shipped local files since M2**: `COPY apps/worker` included the generated
  evaluation datasets and the local model cache (~900 MB with M3's dataset), which also made the
  image build hang while sending the context. `.dockerignore` now excludes them; images download and
  verify their own models as designed.
- The M2 e2e photos were captured turning left; with the new guide their furniture would be
  mirrored. The M2 e2e now unticks furniture, and the M3 e2e uses a new fixture captured turning
  right.

## Known limitations

- Accuracy as above; real-photo accuracy not measured.
- Only the 12 floor categories of the catalogue are detected (no lamps, rugs, TVs, wall decor).
- Depth of a piece is not observable from one view: the category's typical depth is used.
- Rotation is limited to the room axes; pieces at an angle are proposed square to the walls.
- The model list in the picker shows names, not thumbnails; no overlay of boxes on the photos yet
  (the boxes are in the result, so this is UI work only).
- Stage 4 needs stage 3: if the room cannot be measured from the photos, furniture is skipped with
  a warning.
- Carried over: M2 accuracy target, polling instead of SSE in the UI, account export/deletion,
  Keycloak production mode, CI never run on GitHub, GPU frame rate not measured.

## Technical debt

| Item | Plan |
|---|---|
| Placement error dominated by room geometry | Improving stage 3 (M2 report, option 2) improves furniture for free |
| Typical sizes per category duplicated (worker table vs catalogue) | Generate the worker table from the catalogue at build time if the catalogue grows |
| Box overlay in the review UI | Small UI task; data already in the result |
| Evaluation needs the dev stack to render | Same as M2; headless renderer container for CI |

## Decisions (ADRs)

[0013](../adr/0013-ml-models-layout-and-furniture.md) updated. Choices worth your review:
- **Grounding DINO tiny int8** confirmed; **SAM 2 and DINOv2 dropped** (no measured need).
- **Own WordPiece tokeniser** instead of a dependency (fixed prompts only, reference-tested).
- **Capture direction changed to clockwise** (UI text updated in both languages).
- **Pieces ≥ 50 % confidence start ticked**; the user decides for every piece.

## Proposal for M4 (styles)

Per the brief: at least 5 declarative styles, applied to a variant, side-by-side comparison,
screenshot and GLB export.

1. **Style schema** (JSON, validated like the scene schema): palette, wall/floor/ceiling materials
   (CC0 ambientCG, pinned like the catalogue), preferred catalogue styles per category, lighting.
   Six presets to start: Scandinavian, Industrial, Minimal, Classic, Japandi, Mid-century (the
   style tags already used by the catalogue).
2. **Apply to a variant** as one undoable command: materials on walls/floors, optional model swaps
   to the same category in the chosen style (closest size, same ranking as M3), never moving pieces.
3. **Side-by-side comparison** of two variants in synchronised 3D views (shared camera).
4. **Export**: PNG screenshot of the 3D view and GLB of the variant (three.js GLTFExporter;
   licences of embedded CC0 assets listed in the GLB metadata).
5. Tests: schema and command unit tests, visual regression on a fixed camera, e2e
   "apply style → compare → export"; bundle budget kept (exporter loaded on demand).
