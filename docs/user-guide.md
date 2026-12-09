# HomeTwin user guide

HomeTwin builds a 3D model of your home from a short description, a drawing or photos, lets you
furnish and restyle it, and compare versions side by side. The rule everywhere: **the computer
proposes, you decide**. Nothing it estimates enters your plan until you confirm it, and every step
can be undone.

## 1. Sign in and create a home

Sign in (or register), then **New home** and give it a name. Each home in **My homes** shows a
small isometric drawing of its ground floor. A short tour (three cards, **Skip** to close it)
appears the first time. Open a home to reach the editor: the plan and the 3D view fill the
window, with the toolbar and the panels floating over them (**Hide panels** gives the whole window
to the view; on narrow screens the panels stack below). **Demo** shows a furnished sample home
without signing in.

### Start from a floor plan

**Start from a floor plan** (in **My homes**) asks how you want to start:

- **I have a floor plan**: a photo or scan of a sketch on paper, or an existing plan (JPEG, PNG,
  WebP or PDF, up to 16 MB; for a PDF the first page is used). Draw one line per wall and leave a
  gap where a door is. Your server reads the lines; this takes a few seconds.
- **I'll draw it here**: draw the walls with the mouse, a pen or a finger (**Undo stroke**,
  **Clear all**), then **I'm done**.
- **I'll describe it in words**: type the rooms, one per line, as in the "Rooms" panel.
- **I have photos of the rooms** or **Start from scratch**: the editor opens straight away.

Then **Here is what I understood** shows the plan it read and asks its doubts one at a time,
highlighting what each one is about: the length of one wall (one measurement sizes everything;
`3,5` and `3.5` both work), whether a gap is a door, a passage, a window or nothing, the name of
each room. **Skip** leaves a question for later, **Skip the questions** builds with what it has:
unnamed rooms get a number, unconfirmed gaps become doors. **Create the home** puts everything on
the ground floor in one step you can undo, and opens the editor.

If your administrator has enabled it, a box lets you **also send the drawing to an external
vision model** (Anthropic). It is off unless you tick it, every time, and the page says so before
the drawing leaves your server. The model reads room names and written measurements too; if it is
busy or fails, the reading carries on without it and the page tells you.

## 2. Rooms

- **Describe them** in the "Rooms" panel, in Italian or English, one room per line:
  `soggiorno 5x4 m, altezza 2,70, finestra a nord larga 1,2 m, porta a est`.
- **Shapes from text**: L and U rooms, e.g. `soggiorno a L 6x5, rientro 2x2 a nord-est` or
  `salone a U 8x6, rientro 3x2 a sud` (the cut-out's size and corner or side; without a size,
  half the room is cut out and a warning says so).
- **Draw a room of any shape** with **Draw room**: click its corners, then click the first corner
  again or press Enter (Esc starts again). One wall is made for each side.
- **Snapping while drawing** (rooms and walls): within 25 cm the point catches an existing corner
  (a ring shows it), the horizontal or vertical through the previous corner (a dashed guide shows
  the right angle) or the line of an existing wall; otherwise it follows the grid. Hold **Alt** to
  place a point freely.
- **Change a room's shape**: select the room, drag a corner (corners shared with other rooms move
  together), click **+** on a side to add a corner, double-click a corner to remove it.
- **Draw walls** with the wall tool (click the start and end points; Esc cancels).
- **French windows**: select a wall and click **Add French window** (1.2 × 2.2 m, down to the
  floor), or write `portafinestra` in a room description. In Properties an opening can be turned
  into a door, window, French window or passage.
- **From photos** ("Room from photos"): stand near the middle of the room, phone upright, wide
  (0.5x) lens; one photo per wall, starting with the wall at the top of your plan, then turning to
  your right. Type one known measurement (e.g. `altezza 2,70`) to get metres. Check the proposed
  width, depth and height (each shows where it came from and how sure it is), correct them, then
  **Add to plan**. Estimates from photos are typically within 10–15 %, sometimes more: always check.

## 3. Attics, beams, skylights, floors and stairs

- **Ceiling** (room properties): flat, single slope (lowest and highest height, which way it
  rises) or gable (knee wall height, ridge height, ridge direction and offset). The walls follow
  the ceiling: knee walls under the eaves, a peak on the gable ends. The figures below show the
  floor area, the **area with height ≥ 1.50 m**, the average height and the volume. They are for
  information only: local rules on habitable attics may define them differently.
- **Exposed beams**: rafters along the slope (with a ridge beam on a gable) or beams east–west or
  north–south, with spacing and section. **Replace beams** regenerates them after a change.
- **Skylights**: pick a standard size (55×78 to 114×118 cm) and **Add skylight**; move, resize or
  turn it in its properties. A warning appears if it sticks out of the room or crosses the ridge.
- **Floors** (left panel): add a floor on top, duplicate one (its rooms, walls and openings), rename
  it or change its height above ground. The plan and the 3D view show the selected floor (and the
  floors below it in 3D). Deleting a floor also deletes the stairs to it and the furniture on it.
- **Stairs**: on a floor with another floor above, **Add stair to …** places a straight stair inside
  a room. Choose straight, L, U or spiral, the width, the length and the number of risers. The
  properties show riser, tread and the comfort rule (2 risers + tread between 58 and 66 cm), with a
  suggested number of risers. The stairwell is cut in the floor above automatically.
- Furniture taller than the ceiling above it (under a slope) is outlined in red, like overlaps.
- **Doors and windows under a slope** cannot go above the ceiling: their height (then the sill) is
  reduced to stay 5 cm under the wall top, and Properties shows the limit. If you lower a ceiling
  afterwards, an opening left above it is flagged with a **Fit under the ceiling** button.
- **Roof**: rooms with a sloped ceiling and nothing above get a roof in 3D, one slab per slope,
  overhanging the walls by 30 cm. It shows with **Full height**, when walking and from the floors
  below, and is included in the GLB export.
- **Walking up and down**: in walk mode, walk onto a stair to climb it; at the top you are on the
  upper floor (the floor list follows). Walls stop you except across doors, passages and French
  windows.

## 4. Furniture

- **Catalogue**: search (in Italian or English), filter by category or style, **Add**. Select a
  room first and the piece lands in it. Move with the mouse or the arrow keys, rotate with `R`,
  snap to the nearest wall. Pieces that overlap are outlined in red; pieces at different heights
  (a wall unit over a base unit, a hood over the hob) and rugs do not count as overlapping.
- **What is in it**: kitchen units in four finishes (white, oak, anthracite, cream: base, drawers,
  sink, hob, corner, dishwasher, wall units, oven and fridge columns, pantry, island) and hoods;
  fridges, dishwasher, washer, dryer; toilets, bidet, washbasins, vanity units, showers, straight
  and corner bathtubs, towel radiator; beds, wardrobes, chests, dressers, shoe cabinet, coat
  stand; sofas, TV units, television, bookcases, rugs, lamps, plants, desks, office and gaming
  chairs, tables and kitchen chairs.
- **Kitchen runs**: drag a unit against a wall, next to another unit on the same wall: it snaps
  side by side. Wall units and hoods are placed at their usual height (1.45 m, 1.55 m) and can be
  raised or lowered in Properties.
- **On top of furniture**: drag a small piece (a lamp, a plant, a television) onto a table, chest,
  desk or unit whose top is between 0.3 and 1.3 m: it rests on it. Drag it off and it goes back to
  the floor. One level only (nothing on top of a piece that is already on another).
- **From photos**: tick "Also look for furniture" before estimating. The proposal lists what was
  found with its confidence and the photo it came from; tick what to keep and pick the catalogue
  model (any model, if the guess is wrong). Room and pieces are added in one step, named in the
  app's language; a radiator is placed at its usual height.

## 5. Variants and styles

- **Duplicate variant** keeps the current version and lets you try another on a copy.
- **Styles** panel: choose a style (Scandinavian, Industrial, Minimal, Classic, Japandi,
  Mid-century, Rustic), see what will change, decide whether to swap furniture for models in that
  style, then **Apply**. Floors, walls and lighting change; positions never move. Undo reverts it.
- **Compare and export** shows two variants side by side; the cameras move together (you can
  unlink them). Under each view: **Screenshot (PNG)** and **Export 3D (GLB)**, a file that opens in
  Blender, Windows 3D Viewer or online glTF viewers and lists the CC0 models and textures it uses.

## 6. Saving, undo and keyboard

Changes save automatically (the toolbar shows "All changes saved"). Undo/redo: toolbar buttons
or `Ctrl+Z` / `Ctrl+Shift+Z`. Everything in the panels works with the keyboard (`Tab` to move,
`Enter`/`Space` to activate); walk through the home in 3D with `W A S D` in walk mode.

## 7. Look, themes and commands

- **3D look**: the home is shown as a cut-away "dollhouse". Under the 3D view, **Wall cut** cuts
  the walls of the current floor at 0.9, 1.2 or 1.6 m, or shows them whole (ceilings and beams
  show only at full height). **Camera**: isometric (the default) or perspective, and reset.
  **Quality**: Auto picks one from your graphics card; Fast turns off shadows and ambient
  occlusion, High sharpens them. These choices are remembered in this browser and apply to every
  3D view, the PNG export included.
- **Theme**: the three icons in the top bar choose System, Studio (light) or Glass (dark).
- **Command palette**: `Ctrl+K` (`Cmd+K` on a Mac) or **Commands** in the top bar. Type a few
  letters and press `Enter`: pages, theme, language, and in the editor views, cameras, tools,
  floors, rooms, undo, redo, save and compare.

## 8. Your data

On the home page, **Your data**:
- **Download my data**: a ZIP with all your homes, variants, photos and estimates.
- **Delete my account**: deletes everything immediately and permanently (type the confirmation
  word). Your sign-in identity is managed by the sign-in service; ask your administrator if it
  should be deleted too.

Photos are stored without location or camera metadata. Your administrator may delete old photos
automatically after a set period; rooms and furniture already in your plan are not affected.

## 9. Limits worth knowing

Drawings: straight walls only, one floor at a time; without the external model, names and
measurements written on the paper are not read (you are asked instead). Measured on synthetic
sketches, about 9 rooms in 10 come out right; always look at the proposal before creating it.

Rooms from photos are rectangular with a flat ceiling; doors, windows, sloped ceilings, beams and
skylights come from your description or editing. Walls are straight (no curves). The roof is
plain (one colour) and only over sloped ceilings.
Furniture recognition knows the catalogue's 12 floor categories plus wardrobes, chests of drawers
and radiators (bathtubs, coat stands and floor lamps are tried too), and can confuse look-alikes
(armchair vs sofa, nightstand vs chest of drawers). It does not propose kitchen units, appliances,
toilets, washbasins, showers, TV units, rugs or plants: add those from the catalogue. Styles swap
a piece only for one of the same kind (a base unit for a base unit), so some pieces keep their
look. Pieces can rest on one piece of furniture, not on a stack. Generated pieces have fixed
standard sizes.
