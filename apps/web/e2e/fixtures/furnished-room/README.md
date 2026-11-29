# Furnished room photo fixtures (M3)

Synthetic room `f32` of the M3 furniture dataset (held-out split), rendered by
`apps/worker/datasets/synthetic/` (`generate.py --profile furniture`) with the app's own renderer
and the CC0 catalogue. Released under CC0 1.0 like the rest of the dataset.

Ground truth: width 4.718 m, depth 3.846 m, ceiling 3.04 m. Camera at (2.861, 1.608 m high,
1.98) from the north-west corner; portrait 768×1024, 13 mm-equivalent lens, one photo per wall
turning right: north, east, south, west.

| Piece | Catalogue asset | Position (x east, z south) | Facing |
|---|---|---|---|
| Armchair | `armchair-lounge` | 0.957, 3.231 | north (against the south wall) |
| Sofa | `sofa-classic` | 0.349, 1.069 | east (against the west wall) |
| Stool | `stool-metal` | 4.198, 2.469 | south (free-standing) |
