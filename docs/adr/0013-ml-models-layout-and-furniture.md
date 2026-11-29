# 0013 — Open models for room layout (stage 3) and furniture detection (stage 4)

- Status: accepted. Stage 3: best licence-compatible option measured, M2 accuracy target not met
  and accepted as such (docs/plan/m2-report.md). Stage 4: Grounding DINO tiny confirmed in M3 with
  precision/recall on the held-out split (section "Stage 4 evaluation"); SAM 2 and DINOv2 not
  adopted (see below)
- Date: 2026-11-29

## Context

Reconstruction must run self-hosted on CPU (GPU optional), with models whose **code and weights**
are compatible with Apache-2.0 for any use, worldwide. Many popular checkpoints are
non-commercial or research-only.

## Selection criteria (in order)

1. **Licence** of code and weights: permissive (Apache-2.0, MIT, BSD), no NC/research-only/regional
   limits. Missing licence metadata ⇒ excluded. (Hard gate.)
2. **Runs on ONNX Runtime CPU** with a maintained ONNX export (no PyTorch in the worker image:
   ~150 MB vs ~2 GB).
3. **CPU latency** per photo on the reference laptop (i5-1135G7, 4C/8T, ONNX Runtime 1.32,
   8 threads, median of 5 runs after warm-up, forward pass only).
4. **Quality** on our task, measured on our dataset (not on paper benchmarks).

## Licence check (from each model card's metadata, 2026-11-29)

| Model | Licence (weights) | Verdict |
|---|---|---|
| Depth Anything V2 **Small** | Apache-2.0 | ✅ |
| Depth Anything V2 Base / Large | CC-BY-NC-4.0 | ❌ non-commercial |
| Depth Anything V2 Metric-Indoor-Small | not declared | ❌ unknown |
| Apple DepthPro | Apple AMLR (research only) | ❌ |
| DPT-Hybrid MiDaS (Intel) | Apache-2.0 | ✅ |
| ZoeDepth NYU-KITTI (Intel) | MIT | ✅ licence; ❌ no maintained ONNX export |
| SegFormer (ADE20K) | NVIDIA "other" (non-commercial) | ❌ |
| Mask2Former (ADE20K) | "other" | ❌ |
| OWLv2 base (Google) | Apache-2.0 | ✅ |
| Grounding DINO tiny | Apache-2.0 | ✅ |
| Florence-2 base | MIT | ✅ |
| SAM 2 hiera-tiny | Apache-2.0 | ✅ |
| DINOv2 small | Apache-2.0 | ✅ |
| OpenAI CLIP (HF card) | not declared on the card | ❌ excluded until clarified |

ONNX conversions (onnx-community, Xenova) inherit the upstream licence. Training-data terms are a
residual risk recorded in THIRD_PARTY_LICENSES.md.

## Measured CPU latency (reference laptop)

| Stage | Model (ONNX) | Size | Input | Median |
|---|---|---|---|---|
| 3 | **Depth Anything V2 Small fp32** | 95 MB | 518×518 | **1.34 s** |
| 3 | Depth Anything V2 Small int8 | 26 MB | 518×518 | 4.21 s (dynamic int8 slower on this CPU) |
| 3 | DPT-Hybrid MiDaS uint8 | 118 MB | 384×384 | 2.74 s |
| 4 | **Grounding DINO tiny int8** | 195 MB | 800×800, 2 phrases | **6.89 s** |
| 4 | OWLv2 base quantized | 149 MB | 960×960, 1 query | 11.22 s |

## Decision

**Stage 3 — room geometry: Depth Anything V2 Small (fp32 ONNX) + geometric fitting.**
The depth network is used where it is strong (where surfaces meet: floor/wall and wall/ceiling
boundaries, robust to texture) and classic single-view geometry does the measuring: Manhattan
layout, floor-plane back-projection with known intrinsics (EXIF focal length when available),
metric scale from **one user measurement** (or an assumed 1.5 m camera height when none is given,
flagged as low confidence). Every number carries a confidence; when photos are insufficient the
parametric room from the text description is used (M1 parser). DPT-MiDaS was only benchmarked for
latency; it is not part of the evaluation.

**Stage 4 — furniture (M3): Grounding DINO tiny (int8 ONNX)** for open-vocabulary boxes, prompted
with the catalogue categories, so it only proposes what the catalogue can furnish (faster than
OWLv2 on CPU at the same licence). Placement reuses the stage-3 camera model (details below).
**Deviations from the M2 plan:** SAM 2 tiny is not used (the box bottom edge is enough to place a
piece on the floor; masks would add ~150 MB and seconds per photo for no measured gain) and DINOv2
retrieval is not used (with 28 catalogue models, ranking the detected category's models by
measured width and height is deterministic, testable and free; embeddings can come back with a
larger catalogue). Florence-2 remains the alternative if precision on real photos disappoints.

**Distribution:** model files are not committed; `apps/worker/src/hometwin_worker/reconstruction/models.lock.json` pins URL, SHA-256
and licence. `make models` (and the worker image build) downloads and verifies them; production
images contain the model read-only and never download at runtime (same pattern as the catalogue,
ADR 0012).

## Capture protocol and algorithm (stage 3)

- **Capture guide shown in the UI**: stand near the middle of the room, phone upright, ultra-wide
  (0.5x, ≈13 mm equivalent) lens, one photo per wall turning in one direction. A 26 mm landscape
  photo usually shows no floor/ceiling boundary, which the geometry needs.
- Per image column the relative inverse depth is fitted with three pieces (ceiling linear, wall
  constant, floor linear); the breakpoints are the wall's floor and ceiling lines.
- Camera pitch: MAP estimate that makes the ceiling/floor distance ratio constant across columns
  (robust variance, ±8°), with a Gaussian prior on 0° of weight `PITCH_PRIOR_WEIGHT = 5e-4`,
  **tuned on the training split only**.
- The floor line is back-projected onto the floor plane; RANSAC finds the frontal wall (±35°,
  0.25–8 camera heights), side walls by 1-D clustering of the remaining points.
- Room size: median of the opposite-photo pairs (0+2, 1+3) and of left+right walls in each photo.
  Scale: typed height, else typed width, else typed depth, else assumed 1.5 m camera height.

## Capture protocol and algorithm (stage 4)

- Capture guide since M3: after the first wall, **turn right** (clockwise). Room size does not
  depend on the direction, furniture positions do (mirror image otherwise).
- One detector pass per photo with all categories in one prompt (`sofa . armchair . … .`), prompt
  tokenised by our WordPiece code (identical ids to the reference tokenizer, tested). Boxes as wide
  as the image are dropped (floor/wall surfaces), class-agnostic NMS, score ≥ 0.25 (chosen on the
  training split: best F1).
- Camera pose per photo from stage 3: position from the ratio of the distances to opposite walls,
  bearing = 90° × photo index − facing-wall angle (median bearing error 1.7° on the training split).
- Box bottom edge → floor point (front of the piece); half a typical depth further away = centre.
  Width and height from the box at that distance. The category is then chosen among the detector
  label's look-alikes (e.g. sofa/armchair) by the measured size: exact category accuracy on the
  training split went from 32 % to 66 %.
- Wall pieces (sofa, shelf, bed, …) within 45 cm of a wall get their back against it, facing into
  the room; others face the camera, snapped to the room axes. Duplicates from overlapping photos are
  merged (closer than half the larger width + 0.3 m).
- The web ranks the catalogue models of the category by measured size; the user can pick any model
  (also of another category), untick pieces, and correct the room size (positions rescale).

## Stage 4 evaluation (synthetic CC0 furniture dataset, held-out split)

Dataset: `generate.py --profile furniture`, 48 fully furnished rooms (seed 11; 3.0–6.5 m sides,
2–4 pieces against walls plus 0–2 free-standing tables, chairs and stools), photos turning right.
Rooms f00–f23 were used for development and tuning (threshold, look-alike sizes), **f24–f47 only
for these numbers** (`make eval-furniture`). A prediction matches the closest unmatched true piece
within 1 m on the plan. "Oracle pose" uses the true camera pose and room size (detector +
placement only); "pipeline" is the real job with the ceiling height typed.

| | Oracle pose | Pipeline |
|---|---|---|
| Pieces (true / predicted) | 89 / 87 | 89 / 89 |
| Precision | 0.87 | 0.71 |
| Recall | 0.85 | 0.71 |
| Exact category on matches | 58 % | 51 % |
| Family (seating, storage, tables…) on matches | 78 % | 70 % |
| Position error mean / median | 0.17 / 0.11 m | 0.48 / 0.47 m |
| Width error mean / median | 21 % / 12 % | 24 % / 14 % |
| Orientation within 45° (pieces with a front) | 89 % (n=70) | 83 % (n=59) |
| Catalogue model: right one ranked 1st / in top 3 (right category) | 68 % / 100 % (n=44) | 69 % / 100 % (n=32) |

Recall by category (pipeline): armchair 10/12, bed 1/2, cabinet 5/7, chair 6/8, coffee-table 1/1, desk 3/4, dining-table 1/4, nightstand 15/17, shelf 12/16, side-table 1/2, sofa 7/11, stool 1/5.

Targets (fixed from the training split before this evaluation): oracle precision and recall ≥ 0.80,
median position ≤ 0.25 m, category ≥ 60 %; pipeline precision and recall ≥ 0.65, median position
≤ 0.60 m. See docs/plan/m3-report.md for which are met.

## Evaluation (synthetic CC0 dataset, held-out split)

Dataset: 48 procedurally generated rooms (seed 7; 2.4–6.5 m sides, 2.4–3.2 m ceilings, camera
height 1.3–1.7 m and ±20 % off-centre, ±6° heading jitter, half
furnished with the CC0 catalogue), 4 portrait photos each, rendered with the app's own three.js
renderer; ground truth is exact. Rooms 0–23 were used for development and tuning, **rooms 24–47
only for the numbers below** (`make eval-synthetic`). Error = |estimate − truth| / truth, on the
dimensions the user did **not** type. "Oracle" uses exact rendered depth instead of the network,
isolating geometry error from depth-network error.

| Typed measurement | Dimension | Model mean / median / p90 | Oracle mean / median |
|---|---|---|---|
| height | width | 23.2 / 9.8 / 54.8 % | 7.8 / 6.3 % |
| height | depth | 26.6 / 13.7 / 36.1 % | 11.7 / 6.5 % |
| width | depth | 19.8 / 13.7 / 29.3 % | 11.0 / 9.1 % |
| width | height | 16.3 / 10.8 / 35.4 % | 8.4 / 6.9 % |
| none (1.5 m assumed) | width | 24.5 / 14.9 / 37.7 % | 11.9 / 9.3 % |
| none (1.5 m assumed) | depth | 22.6 / 13.5 / 34.6 % | 15.3 / 8.6 % |
| none (1.5 m assumed) | height | 12.7 / 11.2 / 24.2 % | 11.2 / 7.8 % |

Unusable photos: 4/96 with the model, 11/96 with the oracle (the oracle has no smoothing). Model
time ≈ 1.15 s/photo on the reference laptop. Empty rooms (uniform walls) are markedly worse than
furnished ones with the network (width-given depth error mean 27.7 % vs 12.6 %): the error is
dominated by depth-network boundary errors on textureless surfaces, not by the geometry.

**Target proposed for M2: mean error ≤ 15 % on untyped dimensions with one typed measurement.**
Not met (mean 16–27 %); medians are 10–14 %. The product owner accepted M2 with the target
recorded as not met (2026-11-29); accuracy work is deferred. The UI therefore shows every value with source and
confidence and requires the user to confirm or correct it before it enters the plan.

## Consequences

- One stage-3 inference ≈ 1.2–1.4 s per photo on CPU, plus fitting (< 0.2 s): a 4-photo room in ≈ 6 s.
- Stage 4 adds ≈ 6–9 s per photo on the reference laptop (≈ 30–40 s for a room) and ~200 MB to
  the worker image; it is opt-in per room and the model loads on first use.
- The synthetic dataset has clean renders; real phone photos (lens distortion, clutter, lighting)
  are expected to be worse. A real-photo evaluation needs a CC0 dataset with measured ground truth,
  which does not exist yet (see M2 report).
- No dependency on non-commercial weights; the external VLM/LLM plugin stays optional and off.
- Quality limits are measured and published in each milestone report.
