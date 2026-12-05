import type { CatalogAsset } from '@hometwin/catalog';
import type { HomeScene } from '@hometwin/scene-schema';

/**
 * Furnishing of the sample home (the scene-schema fixture `three-rooms`) with real catalogue
 * models, oak and tile floors (Japandi style), for the design preview. Positions are in the fixture's
 * coordinates: living room 5×4 m at the origin, kitchen east of it, bedroom south of it.
 */
const PLACES: { assetId: string; roomId: string; x: number; z: number; rotationY: number }[] = [
  { assetId: 'sofa-modern-3', roomId: 'room-living', x: 2.5, z: 3.45, rotationY: Math.PI },
  { assetId: 'coffee-table-round', roomId: 'room-living', x: 2.5, z: 2.2, rotationY: 0 },
  { assetId: 'armchair-lounge', roomId: 'room-living', x: 0.75, z: 1.7, rotationY: Math.PI / 2 },
  { assetId: 'sideboard-modern', roomId: 'room-living', x: 3.4, z: 0.32, rotationY: 0 },
  { assetId: 'table-round-wood', roomId: 'room-kitchen', x: 6.5, z: 2, rotationY: 0 },
  { assetId: 'chair-dining', roomId: 'room-kitchen', x: 6.5, z: 1.4, rotationY: 0 },
  { assetId: 'chair-dining', roomId: 'room-kitchen', x: 6.5, z: 2.6, rotationY: Math.PI },
  { assetId: 'chair-dining', roomId: 'room-kitchen', x: 5.9, z: 2, rotationY: Math.PI / 2 },
  { assetId: 'chair-dining', roomId: 'room-kitchen', x: 7.1, z: 2, rotationY: -Math.PI / 2 },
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
        position: { x: p.x, y: 0, z: p.z },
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
