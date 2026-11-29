# M2 report — Room from photos and text

Date: 2026-11-29 · Status: **feature complete and verified end to end; the accuracy target I
proposed is not met. Accepted by the product owner on 2026-11-29 with the target recorded as not
met (option 1 below); work continues with M3.** GitHub CI still not executed (no remote).

## What was built

| Area | Delivered |
|---|---|
| Photo upload (API) | `POST /api/v1/homes/{id}/photos` (multipart). Type from magic bytes (JPEG/PNG/WebP), 15 MB / 16 MiB body limit on this route only, 60 photos per home, 40 MP pixel limit **before** decoding, `verify()` + full decode, EXIF orientation applied, then **re-encoded** as a new JPEG (≤ 2048 px, q88) carrying no metadata: EXIF, GPS, XMP, ICC and polyglot payloads do not survive. Only the 35 mm-equivalent focal length is kept, in its own column. Quality checks: too dark, too bright, blurry, low resolution. Optional ClamAV (clamd INSTREAM, fails closed). Random storage keys, private bucket, presigned URLs (≤ 300 s) after the ownership check. Deleting a photo or a home deletes the objects too |
| Reconstruction jobs (API) | `reconstruction_jobs` table (status/progress check constraints). `POST /homes/{id}/reconstructions` → 202 + `Location`. Limits: 2 active jobs per home, 4 photos per room, photos must belong to the home (else 404). `GET /reconstructions/{id}` and an SSE stream `GET …/events` (progress/done, keep-alive, ends after 600 s). The API enqueues by task name only and imports no worker code |
| Worker (stage 3) | Depth Anything V2 Small (Apache-2.0, ONNX, CPU) → per-column three-piece fit of the inverse depth (ceiling, wall, floor) → pitch estimate → floor back-projection → RANSAC front wall and side walls → room width/depth/height. Each value carries a **source** (text, photos, photos + text scale, photos + assumed scale, default) and a **confidence**. Metric scale comes from one typed measurement, else an assumed 1.5 m camera height (flagged). Jobs are idempotent (re-delivery recomputes, finished jobs are left alone). Transient errors (DB/S3) retry with backoff; anything else fails with a fixed message and no internals |
| Models | Pinned by URL + SHA-256 + licence in `models.lock.json` (package data). `make models` for local runs. The worker images download and verify the model at **build** time, and production containers read it from a read-only, root-owned path |
| Evaluation | Synthetic CC0 dataset: 48 rooms × 4 portrait photos, rendered with the app's own renderer (route `/synthetic`), exact ground truth, train/test split. `evaluate.py` compares the network against an "oracle" with exact depth, and covers three cases: height typed, width typed, nothing typed |
| Web | "Room from photos" panel in the editor: capture guide (stand in the middle, portrait, 0.5x lens, one photo per wall), a description field ("soggiorno, altezza 2,70"), 4 photo slots with thumbnails and quality badges, progress, and a proposal card with **editable** width/depth/height plus source/confidence and the photos that could not be used. "Add to plan" is an ordinary undoable command. Results are validated in the browser before use |
| Editor core | `parseRoomHint`: a room name plus any subset of measurements (the M1 parser requires W×D) |
| Docs | ADR 0013 (models, algorithm, evaluation); threat model v0.3; licences (Python deps incl. psycopg LGPL note, model card table); README, CHANGELOG |

## How to try it

```sh
make setup              # also builds the worker image with the verified model (~95 MB, once)
make dev                # http://localhost:5173 → sign in → open a home → "Room from photos"
make models             # only for running the worker or evaluation outside Docker
make dev-detached && make eval-synthetic   # regenerates, renders and evaluates the dataset
```

In the panel, type `soggiorno, altezza 2,70` (any one measurement makes the result metric), then
add one photo per wall following the guide. Click "Estimate room", correct the numbers if
needed, then "Add to plan". The four photos in `apps/web/e2e/fixtures/room-photos/` are a ready
example (truth 6.12 × 3.17 × 2.45 m).

## Verification actually performed (Windows 11, i5-1135G7, Docker Desktop)

| Check | Result |
|---|---|
| API tests (unit + Testcontainers: Postgres, Valkey, real SeaweedFS) | 109 passed, coverage 91 % |
| Worker tests (unit + Postgres migrated with the API's migrations + SeaweedFS) | 24 passed, coverage 94 % |
| Scene-schema Python | 39 passed, 100 % |
| editor-core | 66 passed, 99 % lines |
| Web unit (Vitest) | 99 passed; 95 % lines / 86 % branches |
| Ruff, ruff format, mypy strict; ESLint, Prettier, tsc strict | clean |
| Codegen drift (schema types, Pydantic, OpenAPI, client) | none |
| Bundle budget | initial chunk 131.7 kB brotli (budget 135; M1 130.7) |
| Worker image build | model downloaded and SHA-256 verified inside the build |
| E2E dev stack (Playwright, 7 tests) | all passed, including the new M2 test: real upload → real worker and model → proposal → user corrects the width → room in the plan. That run proposed **5.87 × 3.15 m for a 6.12 × 3.17 m room** (−4 %, −1 %) |
| E2E production-like stack (read-only containers, strict CSP) | all 7 passed, including the M2 photo flow with the read-only worker and the baked-in model |

## Accuracy

Held-out rooms 24–47 only. These rooms were never used while developing or tuning (the single
tuned constant, the pitch prior, was chosen on rooms 0–23). Error is relative, on the
dimensions the user did **not** type.

| Typed | Dimension | Network: mean / median / p90 | Exact-depth oracle: mean / median |
|---|---|---|---|
| height | width | 23.2 / 9.8 / 54.8 % | 7.8 / 6.3 % |
| height | depth | 26.6 / 13.7 / 36.1 % | 11.7 / 6.5 % |
| width | depth | 19.8 / 13.7 / 29.3 % | 11.0 / 9.1 % |
| width | height | 16.3 / 10.8 / 35.4 % | 8.4 / 6.9 % |
| nothing | width / depth / height | 24.5 / 22.6 / 12.7 % (means) | 11.9 / 15.3 / 11.2 % |

Unusable photos: 4 of 96. Time: ≈ 1.15 s of inference per photo on CPU (≈ 5 s for a 4-photo
room, plus model loading on the worker's first job).

**Target.** The M1 report suggested ≤ 10 %. Once the first measurements were in, I proposed
**mean ≤ 15 % on the untyped dimensions with one typed measurement**. **It is not met:** means
are 16–27 %, medians 10–14 %. Typical rooms are fine; a minority of large errors (p90 30–55 %)
pull the mean up.

Where the error comes from, measured rather than guessed:
- The geometry is not the main problem: with exact depth the same code reaches 8–12 % mean.
- The network's floor/wall boundaries are the main problem, especially on **empty rooms with
  uniform walls** (width typed, depth error: mean 27.7 % empty vs 12.6 % furnished).
- The dataset is synthetic. Real phone photos add lens distortion, clutter and difficult light,
  so they will probably be worse. No CC0 real-photo dataset with measured room dimensions
  exists that I could use.

Mitigation in the product (already in place): every value shows its source and confidence. The
user must confirm or edit it, and nothing enters the plan without that confirmation ("AI
proposes, user corrects").

## Bugs found by the tests and fixed during M2

- A sharpness metric was fooled by image borders, so flat images scored as sharp (unit test).
  Fixed by cropping the border.
- A wall normal flipped about 180° and turned the room frame (geometry tests); the normal is now
  oriented towards the camera.
- RANSAC locked onto side walls, and pitch hit its bounds, producing outliers of 100 % or more
  on the dataset. Fixed with a frontal-angle constraint, distance bounds and a robust variance.
- The residual filter dropped clean side-wall columns; it now has an absolute floor.
- The worker declared the API's tables with String columns where Postgres has UUID/JSONB (caught
  by the worker's integration test against real migrations).
- Production install could not find `models.lock.json` (path computed from the source tree); it
  is now package data, with a test.
- The "focal length unknown" warning was repeated once per photo: a case-sensitive check. React
  then reported duplicate keys. Caught by the new e2e test; fixed in the worker and the UI.
- The M1 text parser needs W×D, so "soggiorno, altezza 2,70" produced nothing for the photo
  flow; added `parseRoomHint` (component test).
- Web coverage gate: WebGL-only pages (Scene3D, Thumbnail, Synthetic) are now excluded like
  HomeViewer and covered by e2e. The synthetic-spec validator got unit tests.

## Known limitations

- **Accuracy below target** (above). Rectangular rooms only; no doors/windows from photos yet
  (they come from text or manual editing).
- The review UI shows numbers, not an overlay of the detected walls on the photos (M1's proposal
  listed an overlay; postponed).
- One room per estimate in the UI (the API accepts several rooms per job).
- The UI polls the job every second. The SSE endpoint exists and is tested, but the UI does not
  use it yet.
- Photos without EXIF focal length (screenshots, some messaging apps) are assumed to be 0.5x
  (13 mm), with a warning. A 1x photo then gives wrong sizes.
- Re-encoding drops ICC profiles: Display-P3 phone photos are shown and stored as sRGB without
  conversion, so colours shift slightly. This does not affect geometry.
- ClamAV is off by default; no automatic photo retention period yet (GDPR docs in M5).
- Real-photo accuracy has not been measured.
- Still open from earlier milestones: account export/deletion, Keycloak production mode, CI
  never run on GitHub, GPU frame rate not measured on reference hardware.

## Technical debt

| Item | Plan |
|---|---|
| Accuracy on textureless walls | See options below |
| Polling instead of SSE in the UI | Switch the panel to `EventSource` (CSP already allows same-origin `connect-src`) |
| Evaluation needs the dev stack to render | Commit nothing new; consider a headless renderer container for CI in M3 |
| psycopg is LGPL-3.0 | Acceptable as an unmodified, replaceable dependency; asyncpg (Apache-2.0) with a small sync wrapper would remove the note |

## Decisions (ADRs)

[0013](../adr/0013-ml-models-layout-and-furniture.md) is updated with the capture protocol, the
algorithm, the evaluation method and these numbers. Choices worth your review:
- **Depth Anything V2 Small** is the only depth network used. Base/Large are better but CC-BY-NC.
- **CPU-only ONNX Runtime** with no PyTorch in the images.
- **Model baked into the worker image** (+95 MB) rather than downloaded at runtime.
- **The capture protocol is part of the method**: 0.5x lens, portrait, one photo per wall.

## Decision (taken 2026-11-29: option 1)

The proposed target (mean ≤ 15 %) is a product decision, so I did not lower it myself. The
product owner chose option 1: M2 is accepted with the target recorded as not met. Options were:

1. **Accept M2 as is.** Record the target as not met and move to M3 (furniture). Proposals
   always need confirmation, and the numbers are published.
2. **Spend more time on accuracy before M3.** The most promising steps, in order:
   - Use the median depth of several rotated or flipped passes, which cuts boundary noise.
   - Detect the floor/wall line directly in the image (edge and vanishing-point cues) and use
     depth only to choose between candidates.
   - Use a **multi-photo consistency** check: the four photos share the camera position, so
     opposite walls must agree.
   The oracle result (8–12 %) is roughly the best these steps can reach.
3. **Change the target to a median** (e.g. median ≤ 15 % and p90 ≤ 40 %). That metric fits a
   tool where the user confirms every value, and it is met today except for the p90 of width
   with height typed (55 %).

## Proposal for M3 (furniture recognition)

1. Grounding DINO tiny (ADR 0013, provisional) for boxes with the catalogue categories as
   prompts; DINOv2-small embeddings to suggest the closest CC0 model; SAM 2 tiny only if masks
   are needed for footprint estimates.
2. Place each detection on the floor using the stage-3 geometry (same camera model), with size
   from the box and the room scale.
3. Review UI: detected items listed per photo with confidence; accept, swap model, or delete.
4. Synthetic furniture ground truth already exists in the dataset; report precision and recall
   per category and position error, with thresholds proposed after the first measurement.
