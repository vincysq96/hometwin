# M8 plan — From a sketch to a home, step by step

Status: **accepted (2026-12-05)**. Product owner decisions: **hybrid engine** (classic pipeline
always self-hosted + optional external vision-language model, off by default); accept **photos
or scans of paper sketches, freehand drawing in the app and existing plans (image or PDF)**;
the **wizard covers every way to start**; **M8 is the drawing work**, the M6 debt (opening height
under slopes, draw-room snapping, stair climbing) moves to M9.

## Requirement (product owner, 2026-12-05)

A more guided, much easier experience: users start from a drawing of their floor plan, even a
rough one; something analyses the drawing, a model understands how to read it, and the home is
rebuilt from it.

## Where we are (v0.1 + M7)

| Path to a first plan | Today |
|---|---|
| Describe in words | Deterministic Italian/English parser (M1, L and U rooms since M6) |
| Draw in the editor | Room corner by corner (M6), one room at a time, no snapping yet (M8 debt) |
| Photos of each room | Depth model + geometry, 4 photos per room, furniture detection (M2–M3) |
| A drawing of the whole plan | **Missing** |
| A guided start | **Missing**: "New home" opens an empty editor |

The worker already has jobs, photo upload, object storage, ONNX models pinned by hash, and a
"propose → you confirm" review UI (M2/M3). The architecture already foresees an optional external
VLM/LLM plugin, **disabled by default** (ADR 0013).

## Proposal

### 1. Guided start (wizard)

"New home" opens a short wizard instead of an empty editor:

1. **How do you want to start?** Draw or photograph your plan · Describe it · Start from photos of
   the rooms · Empty plan.
2. **Your drawing**: photo or scan of a sketch on paper, an existing plan (image or PDF), or draw
   it freehand in the app (mouse, pen, finger). Tips shown next to it: one line per wall, write
   room names and one or two measurements if you know them.
3. **What we understood**: the drawing on the left, the proposed plan over it on the right, rooms
   numbered. Each doubt is a question, one at a time: "Is this a door or a gap?", "How long is
   this wall?" (one measurement sets the scale), "What is this room?". Everything editable by
   dragging, nothing enters the plan without confirmation.
4. **Your home in 3D**, then the editor, with the next steps suggested (furnish, choose a style).

### 2. Reading the drawing (the "something that analyses it")

A pipeline in the worker, the same job pattern as photos:

1. **Clean-up**: perspective correction of a photographed sheet (find the paper edges), lighting
   normalisation, binarisation.
2. **Lines**: thick strokes → wall segments; straightened and snapped to the dominant angles
   (most homes are at 90°), near-ends joined, small gaps closed.
3. **Rooms**: closed regions between walls → room polygons; openings from gaps and door arcs.
4. **Text**: OCR of room names and dimensions ("4,20", "3.5 m", "420 cm") → labels and scale.
5. **Interpretation**: rules turn this into a scene proposal with a confidence per element;
   low-confidence elements become wizard questions.

**The model that "understands"** — three options for the product owner (see decisions):

- **A. Hybrid (recommended)**: the classic pipeline above always runs self-hosted on CPU; an
  optional vision-language model (an external API such as Claude, enabled by the administrator,
  off by default) reads the drawing and returns a structured proposal validated against the
  scene schema; the two are reconciled and the user confirms. Works without the model, much better
  with it on rough sketches.
- **B. Open models only, self-hosted**: the classic pipeline plus a small open vision-language
  model with a permissive licence on CPU (candidates to check under the ADR 0013 licence gate and
  to measure: they are several GB and may take minutes per drawing on the reference laptop).
- **C. External model as the main engine**: best quality on rough sketches, simplest to build;
  every drawing leaves the server, and it does not work offline or without an API key.

### 3. Measured, not guessed

A dataset of synthetic sketches generated from our own scenes (wobbly hand-drawn lines, gaps,
overshoots, handwritten-style labels, photographed-paper distortion), development and held-out
splits, plus a small set of real sketches drawn by people and measured. Targets fixed on the
development split before the held-out run, as in M2/M3: rooms found, wall position error,
topology (which rooms touch, where the doors are), area error after the one typed measurement.

### 4. Tests

Unit tests for every pipeline stage on synthetic inputs with exact ground truth; wizard
components and question flow; e2e: draw in the app → proposal → answer the questions → 3D;
upload a photographed sketch → same; the model path with a recorded response (the real model is
called only in an opt-in manual check, never in CI).

## Decisions (2026-12-05)

1. Engine: **A, hybrid**. The external model is a plugin the administrator enables with an API
   key; the drawing is sent only when it is on, and the UI says so before upload.
2. Drawings: **all three** — photo or scan of a paper sketch, freehand in the app, existing plans
   (image or PDF).
3. Wizard: **every way to start** (drawing, words, room photos, empty plan).
4. Scope: **M8 = from a sketch to a home**; the M6 debt moves to M9.
