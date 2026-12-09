# 0020 — Reading floor-plan drawings

- Status: accepted
- Date: 2026-12-05

## Context

M8 lets users start a home from a drawing of the floor plan: a photo or scan of a sketch on paper,
an existing plan (image or PDF), or a sketch drawn in the app ([m8-plan.md](../plan/m8-plan.md)).
The product owner chose a **hybrid** engine: a classic pipeline that always runs on the user's
own server, plus an optional external vision-language model, off by default (ADR 0013 already
foresaw an optional external model plugin). Nothing read from a drawing may enter a plan without
the user confirming it, as for photos (M2–M3).

## Decisions

1. **Two halves, split where the data is.** The worker turns a picture into straight strokes;
   `@hometwin/editor-core` turns strokes into rooms, walls, openings and questions. The freehand
   sketch skips the worker (the browser already has the strokes), and the same interpretation
   code runs for both, so it is unit-tested once and measured once.
2. **Worker: picture → strokes** (`apps/worker/.../plan/drawing.py`, OpenCV). Find the sheet and
   flatten it (largest bright quadrilateral), divide by a closed version of the image to remove
   shadows, threshold the ink, knit one-pixel breaks along the two axes, drop small marks
   (letters, numbers, and words knitted into solid bars) but keep long thin stubs of wall,
   thin the strokes, probabilistic Hough lines, drop short off-axis pieces (door swings). No OCR
   in the classic pipeline.
3. **Core: strokes → proposal** (`sketch-graph.ts`, `sketch.ts`). Find the dominant angle and
   straighten; merge collinear pieces (breaks up to 3 % of the drawing's diagonal are a pen
   lifting; up to 16 % a door or passage, remembered as an opening); join near ends; run a stroke
   that ends in the air on to the first wall ahead (a T) or to meet a wall that also stops short
   (an L), and remember it as a door when the run-on is longer than a pen lift; snap ends onto
   the walls they touch; planar graph, prune dangling pieces, faces as rooms (smallest 7 % of
   the diagonal on a side). Labels and measurements, when known, name the rooms and set the
   scale; otherwise the user is asked: one wall length (that sizes everything), each opening,
   each name. One undoable command builds the confirmed proposal on the first floor.
4. **Same job table and task as photos.** `POST /homes/{id}/plan-readings` stores
   `{"kind": "plan", "photoId", "useModel"}` in a reconstruction job; the Celery task dispatches
   on `kind`. The drawing is uploaded with the photo endpoint (same checks, metadata stripping,
   antivirus and retention).
5. **Optional vision model plugin** (`plan/vision.py`). Off unless the administrator sets
   `HOMETWIN_PLAN_MODEL=anthropic`; `GET /features` tells the web app, which then shows a box the
   user must tick **each time**, with a warning that the drawing leaves the server. The worker
   resizes the sheet to the model's high-resolution image limits, asks for a JSON answer fixed by
   a schema (rooms, names, written measurements, openings) and scales it back. Its answer is
   reconciled with the lines; rooms only the model saw become questions. Any failure (no key,
   busy, refused, invalid answer, network) is a status on the result, never a failed job: the
   classic reading always comes back. Model id `claude-opus-5-5` by default, configurable.
6. **PDF in the browser.** `pdfjs-dist` renders the first page of a PDF to an image before upload,
   loaded only when a PDF is chosen (its own chunk; the initial bundle is unchanged). The server
   never parses PDFs.
7. **Measured on synthetic sketches.** `apps/worker/datasets/sketches/generate.py` draws plans
   from known rooms with wobbly lines, pen lifts, overshoots, labels, door swings and, for half
   of them, a photographed-paper look; `pnpm --filter @hometwin/editor-core eval:sketch` scores
   the whole chain. Targets were fixed in `targets.json` before measuring; the code was tuned on
   the dev split (seed 23) only, then run once on the held-out split (seed 71). Results in
   `results.json`.

## New dependencies

| Package | Licence | Where |
|---|---|---|
| opencv-python-headless | Apache-2.0 (bundles FFmpeg, LGPL-2.1+, unused and unmodified) | worker |
| anthropic (+ httpx2, httpcore2, jiter, docstring-parser, truststore) | Apache-2.0 / BSD-3-Clause / MIT | worker, used only when enabled |
| pdfjs-dist | Apache-2.0 | web, lazy chunk |

## Consequences

- A drawing reads in a few seconds on CPU, with no model download.
- Without the model, names and measurements written on paper are not read: the user is asked.
  Curved walls and several floors in one drawing are not supported.
- The synthetic sketches are drawn by our own generator: real hand-drawn sketches will differ
  (handwriting, pencil, crossings-out). A set of real sketches is still to be collected.
- When the model is enabled, the administrator's privacy notice must cover sending drawings to
  Anthropic; users still choose per drawing.
