import type { CatalogAsset } from '@hometwin/catalog';
import { pointAlongWall, wallPieces, wallYaw } from '@hometwin/editor-core';
import type { FurnitureItem, Opening, Wall } from '@hometwin/scene-schema';

export interface Box3D {
  key: string;
  position: [number, number, number];
  rotationY: number;
  size: [number, number, number];
}

/** Solid wall pieces (openings cut out) as oriented boxes in world space. */
export function wallBoxes(wall: Wall, openings: readonly Opening[], elevation: number): Box3D[] {
  const yaw = wallYaw(wall);
  return wallPieces(wall, openings).map((p, i) => {
    const c = pointAlongWall(wall, (p.from + p.to) / 2);
    return {
      key: `${wall.id}-${i}`,
      position: [c.x, elevation + (p.bottom + p.top) / 2, c.z],
      rotationY: yaw,
      size: [p.to - p.from, p.top - p.bottom, wall.thickness],
    };
  });
}

/**
 * Scale to apply to a catalogue model (authored at the asset's real size) so it matches the
 * item's stored dimensions and its own scale factors.
 */
export function modelScale(
  item: Pick<FurnitureItem, 'dimensions' | 'scale'>,
  asset: Pick<CatalogAsset, 'dimensions'> | undefined,
): [number, number, number] {
  const d = asset?.dimensions ?? item.dimensions;
  return [
    (item.dimensions.x / d.x) * item.scale.x,
    (item.dimensions.y / d.y) * item.scale.y,
    (item.dimensions.z / d.z) * item.scale.z,
  ];
}

/** Placeholder box for an item (used while loading, on error, or for unknown assets). */
export function itemBox(item: Pick<FurnitureItem, 'dimensions' | 'scale'>): {
  size: [number, number, number];
  y: number;
} {
  const size: [number, number, number] = [
    item.dimensions.x * item.scale.x,
    item.dimensions.y * item.scale.y,
    item.dimensions.z * item.scale.z,
  ];
  return { size, y: size[1] / 2 };
}

/** Distance (m) at which the low-detail model replaces the full one. */
export const LOD_DISTANCE = 9;
export const EYE_HEIGHT = 1.6;
