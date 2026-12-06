# M8 report — From a sketch to a home, step by step

Date: 2026-12-05 · Status: **built, unit-verified and measured on synthetic sketches; API
integration tests and end-to-end not run (Docker Desktop still does not start on the reference
machine); no real hand-drawn sketches yet**. Plan: [m8-plan.md](m8-plan.md) (accepted
2026-12-05: hybrid engine, all three kinds of drawing, every way to start, M6 debt moved to M9).
Design: [ADR 0020](../adr/0020-reading-floor-plan-drawings.md).

## What was built

| Requirement | Delivered |
|---|---|
| A guided, much easier start | `/start` wizard, reached from **Start from a floor plan** in My homes (main button, and in the empty state): floor plan · draw it here · describe it in words · photos of the rooms · start from scratch |
| Start from a drawing, even a rough one | Upload a photo or scan of a paper sketch or an existing plan (JPEG, PNG, WebP, PDF; first PDF page rendered in the browser), or draw it freehand in the app (mouse, pen, finger) |
| Something analyses the drawing | Worker job: sheet found and flattened, shadows removed, ink thresholded and knitted, writing dropped, strokes thinned and turned into straight pieces (OpenCV, CPU, a few seconds) |
| A model understands how to read it | Classic interpretation in `editor-core` (straighten, merge, close corners and T junctions, rooms from the planar graph, openings from gaps) always runs; optional Anthropic vision model reads names, written measurements, rooms and openings, off by default, opt-in per drawing with a warning |
| … and rebuilds it | "Here is what I understood": preview with the subject of each question highlighted, one question at a time (one wall length, each opening, each room name, rooms only the model saw), skip or skip all; one undoable command builds walls, rooms and openings on the ground floor and opens the editor |
| Measured, not guessed | Synthetic sketch generator and an evaluation of the whole chain, targets fixed first, dev / held-out splits |

## Measurements (synthetic sketches, 40 per split, half photographed on dev, 16 of 40 on held-out)

Targets fixed in `apps/worker/datasets/sketches/targets.json` before the first measurement; code
tuned on dev only; held-out generated and run **once**, after the code was frozen. Numbers in
`apps/worker/datasets/sketches/results.json`.

| Metric | Target | Dev (first run) | Dev (final) | **Held-out** |
|---|---|---|---|---|
| Rooms found (recall, IoU ≥ 0.6) | ≥ 0.90 | 0.32 | 0.935 | **0.905** ✓ |
| Rooms right (precision) | ≥ 0.90 | 0.38 | 0.915 | **0.905** ✓ |
| Corner error, median (after one measurement) | ≤ 0.25 m | 0.05 m | 0.04 m | **0.03 m** ✓ |
| Doors found (within 0.6 m) | ≥ 0.70 | 0.41 | 0.986 | **0.925** ✓ |
| Openings that are doors (precision) | ≥ 0.70 | 0.12 | 0.704 | **0.711** ✓ |
| Total area error, median, after one measurement | ≤ 0.10 | 0.058 | 0.001 | **0.001** ✓ |
| Questions before building, median | ≤ 8 | 11.5 | 7.5 | **8.5 ✗** |
| Sketches with every room right | — | 8 / 40 | 34 / 40 | 29 / 40 |

Held-out by kind: clean drawings 0.94 rooms found, 0.92 right, 10 questions (median); photographed
sheets 0.85 found, 0.88 right, corner error 0.22 m, 6 questions.

**One target missed on held-out: questions (8.5 against ≤ 8).** Most questions are about
openings (each gap is asked) and room names (the classic reading does not read handwriting).
Not tuned after the held-out run, by rule. With the vision model on, names and measurements are
read and most of these questions disappear, but that path was not measured (no API key on the
reference machine, and sketches would leave it).

What moved the numbers on dev: knitting broken one-pixel lines (wall coverage 93 % → 99 %),
running dangling ends on to the wall ahead (rooms found 0.32 → 0.58), longer Hough gaps,
recognising written words as marks rather than walls, closing T junctions and doors at the end
of a wall, and leaving door swings out of the walls.

## Verification actually performed (Windows 11, i5-1135G7)

| Check | Result |
|---|---|
| editor-core | 156 passed (33 new for the sketch: graph, interpretation, questions, build); coverage 97.4 % lines / 85.8 % branches |
| Web unit | 181 passed (19 new: wizard, review, freehand canvas, PDF and file checks, plan result parsing, HTTP adapter, polling); coverage 90.1 / 81.9 / 85.1 / 91.4 |
| Worker | 73 passed (22 new: drawing reading on synthetic sheets, the job and its model failures, model plugin with a fake client: image sizing, coordinate scaling, error codes, settings) |
| API unit | 83 passed (3 new: starting a plan reading, ownership, job limit) |
| API integration (2 new: plan reading queued, model flag follows the settings) | **not run** (testcontainers needs Docker) |
| Lint, format, tsc strict, mypy, ruff | clean |
| Bundle budget | initial 133.9 / 135 kB; 3D 263.8 / 270 kB; editor 27.3 / 55 kB; pdf.js in its own lazy chunk |
| Browser (built-in pane, Vite dev server, API faked in the page because Docker is down) | wizard → upload → reading progress → review → build: a valid geometry saved and the editor opened. The real worker was run on a demo sketch outside the stack |
| Compose files | `docker compose config` valid for dev and prod with the new variables |
| Real vision model | **not called** (no key here; CI never calls it). The request shape follows the current SDK and is covered with a fake client |
| E2E | **not written and not run**: they need the dev stack |

## Deviations from the plan

- **"New home" still opens the quick dialog**; the wizard sits beside it as the main button.
  Many e2e specs create homes through the dialog, and replacing it without running them would
  break them blind. Switch once the e2e suite can run.
- **The review asks questions instead of letting the user drag things.** Shapes are changed in
  the editor afterwards (corner dragging from M6). No "next steps" panel after building.
- **No OCR in the classic pipeline**: written names and measurements are read only by the
  optional model; otherwise the user is asked (that is most of the questions).
- **Skipped openings become doors**; the review says how many before building, and they can be
  removed in the editor (the build is one undoable step).
- **No real hand-drawn sketches** measured: everything above is on our own generator's drawings.
- Web coverage excludes two render-only WebGL components from M7 (`ModernStage`,
  `StructureMeshes`), which jsdom cannot run; their builders stay covered.

## Configuration added

`HOMETWIN_PLAN_MODEL` (`off` | `anthropic`, API and worker), `HOMETWIN_PLAN_MODEL_ID` and
`ANTHROPIC_API_KEY` (worker), in `.env.example`, both compose files and
[operations.md](../operations.md). The user guide has a new "Start from a floor plan" section.

## To close M8

1. Restart Windows (or repair Docker Desktop), then run the API integration tests and the e2e
   suite; add e2e for draw → review → 3D and upload → review → 3D.
2. Collect and measure 10–20 real sketches drawn by people (paper, pencil, phone photos).
3. Decide whether to enable the vision model on a test install and measure it on the dev split
   (the drawings are synthetic, so nothing personal leaves the machine).
4. Then make the wizard what "New home" opens.
