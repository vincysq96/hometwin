import type { CatalogAsset } from '@hometwin/catalog';
import type { HomeScene } from '@hometwin/scene-schema';

/**
 * Furnishing of the sample home (the scene-schema fixture `three-rooms`) with real catalogue
 * models, oak and tile floors (Japandi style), for the design preview; since M9 the kitchen has
 * a run of oak units with a hood and wall units, and the living room a rug. Positions are in the fixture's
 * coordinates: living room 5×4 m at the origin, kitchen east of it, bedroom south of it.
 */
// Kitchen run (M9) along the east wall (inner face at x = 7.875), fronts facing west.
const RUN_X = 7.875;
const WEST = -Math.PI / 2;
const run = (assetId: string, z: number, depth: number) => ({
  assetId,
  roomId: 'room-kitchen',
  x: RUN_X - depth / 2,
  z,
  rotationY: WEST,
});

const PLACES: { assetId: string; roomId: string; x: number; z: number; rotationY: number }[] = [
  { assetId: 'rug-160x230-light', roomId: 'room-living', x: 2.5, z: 2.3, rotationY: Math.PI / 2 },
  { assetId: 'sofa-modern-3', roomId: 'room-living', x: 2.5, z: 3.45, rotationY: Math.PI },
  { assetId: 'coffee-table-round', roomId: 'room-living', x: 2.5, z: 2.2, rotationY: 0 },
  { assetId: 'armchair-lounge', roomId: 'room-living', x: 0.75, z: 1.7, rotationY: Math.PI / 2 },
  { assetId: 'sideboard-modern', roomId: 'room-living', x: 3.4, z: 0.32, rotationY: 0 },
  run('kitchen-fridge-column-60-oak', 0.425, 0.62),
  run('kitchen-oven-column-60-oak', 1.025, 0.62),
  run('kitchen-sink-120-oak', 1.925, 0.62),
  run('kitchen-dishwasher-60-oak', 2.825, 0.62),
  run('kitchen-hob-60-oak', 3.425, 0.62),
  run('kitchen-wall-60-oak', 1.625, 0.35),
  run('kitchen-wall-60-oak', 2.225, 0.35),
  run('hood-black-90', 3.425, 0.5),
  { assetId: 'table-round-wood', roomId: 'room-kitchen', x: 6.25, z: 2, rotationY: 0 },
  { assetId: 'chair-dining', roomId: 'room-kitchen', x: 6.25, z: 1.4, rotationY: 0 },
  { assetId: 'chair-dining', roomId: 'room-kitchen', x: 6.25, z: 2.6, rotationY: Math.PI },
  { assetId: 'chair-dining', roomId: 'room-kitchen', x: 5.65, z: 2, rotationY: Math.PI / 2 },
  { assetId: 'chair-dining', roomId: 'room-kitchen', x: 6.85, z: 2, rotationY: -Math.PI / 2 },
  { assetId: 'bed-double-gothic', roomId: 'room-bedroom', x: 2, z: 6.42, rotationY: Math.PI },
  { assetId: 'nightstand-classic', roomId: 'room-bedroom', x: 0.9, z: 7.25, rotationY: Math.PI },
  { assetId: 'nightstand-classic', roomId: 'room-bedroom', x: 3.1, z: 7.25, rotationY: Math.PI },
  { assetId: 'shelves-display', roomId: 'room-bedroom', x: 3.78, z: 5, rotationY: -Math.PI / 2 },
];

export function furnishSample(
  variant: HomeScene['variant'],
  floorId: string,
  assets: ReadonlyMap<string, CatalogAsset>,
): HomeScene['variant'] {
  const furniture = PLACES.flatMap((p, i) => {
    const asset = assets.get(p.assetId);
    if (!asset) return []; // catalogue not built or model missing: leave the spot empty
    return [
      {
        id: `sample-${String(i)}`,
        assetId: p.assetId,
        floorId,
        roomId: p.roomId,
        // Wall units and the hood hang at their catalogue height (M9).
        position: { x: p.x, y: asset.elevation ?? 0, z: p.z },
        rotationY: p.rotationY,
        scale: { x: 1, y: 1, z: 1 },
        dimensions: asset.dimensions,
        provenance: { source: 'manual' as const },
      },
    ];
  });
  const materials = [
    { targetKind: 'roomFloor' as const, targetId: 'room-living', materialId: 'floor-oak' },
    { targetKind: 'roomFloor' as const, targetId: 'room-bedroom', materialId: 'floor-oak' },
    { targetKind: 'roomFloor' as const, targetId: 'room-kitchen', materialId: 'floor-tiles' },
  ];
  return { ...variant, styleId: 'japandi', materials, furniture };
}
