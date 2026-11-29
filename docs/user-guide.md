# HomeTwin user guide (v0.1)

HomeTwin builds a 3D model of your home from a short description, a drawing or photos, lets you
furnish and restyle it, and compare versions side by side. The rule everywhere: **the computer
proposes, you decide**. Nothing it estimates enters your plan until you confirm it, and every step
can be undone.

## 1. Sign in and create a home

Sign in (or register), then **New home** and give it a name. Open it to reach the editor:
the plan on the left of the centre area, the 3D view on the right, panels on both sides.

## 2. Rooms

- **Describe them** in the "Rooms" panel, in Italian or English, one room per line:
  `soggiorno 5x4 m, altezza 2,70, finestra a nord larga 1,2 m, porta a est`.
- **Draw walls** with the wall tool (click the start and end points; Esc cancels).
- **From photos** ("Room from photos"): stand near the middle of the room, phone upright, wide
  (0.5x) lens; one photo per wall, starting with the wall at the top of your plan, then turning to
  your right. Type one known measurement (e.g. `altezza 2,70`) to get metres. Check the proposed
  width, depth and height (each shows where it came from and how sure it is), correct them, then
  **Add to plan**. Estimates from photos are typically within 10–15 %, sometimes more: always check.

## 3. Furniture

- **Catalogue**: search, filter by category or style, **Add**. Select a room first and the piece
  lands in it. Move with the mouse or the arrow keys, rotate with `R`, snap to the nearest wall.
  Pieces that overlap are outlined in red.
- **From photos**: tick "Also look for furniture" before estimating. The proposal lists what was
  found with its confidence and the photo it came from; tick what to keep and pick the catalogue
  model (any model, if the guess is wrong). Room and pieces are added in one step.

## 4. Variants and styles

- **Duplicate variant** keeps the current version and lets you try another on a copy.
- **Styles** panel: choose a style (Scandinavian, Industrial, Minimal, Classic, Japandi,
  Mid-century, Rustic), see what will change, decide whether to swap furniture for models in that
  style, then **Apply**. Floors, walls and lighting change; positions never move. Undo reverts it.
- **Compare and export** shows two variants side by side; the cameras move together (you can
  unlink them). Under each view: **Screenshot (PNG)** and **Export 3D (GLB)**, a file that opens in
  Blender, Windows 3D Viewer or online glTF viewers and lists the CC0 models and textures it uses.

## 5. Saving, undo and keyboard

Changes save automatically (the toolbar shows "All changes saved"). Undo/redo: toolbar buttons
or `Ctrl+Z` / `Ctrl+Shift+Z`. Everything in the panels works with the keyboard (`Tab` to move,
`Enter`/`Space` to activate); walk through the home in 3D with `W A S D` in walk mode.

## 6. Your data

On the home page, **Your data**:
- **Download my data**: a ZIP with all your homes, variants, photos and estimates.
- **Delete my account**: deletes everything immediately and permanently (type the confirmation
  word). Your sign-in identity is managed by the sign-in service; ask your administrator if it
  should be deleted too.

Photos are stored without location or camera metadata. Your administrator may delete old photos
automatically after a set period; rooms and furniture already in your plan are not affected.

## 7. Limits worth knowing

Rooms from photos are rectangular; doors and windows come from your description or editing.
Furniture recognition knows the catalogue's 12 floor categories and can confuse look-alikes
(armchair vs sofa). The catalogue has 28 models, so some styles cannot restyle every piece.
