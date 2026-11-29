import { pointInPolygon, type P2 } from './geometry';
import type { HomeGeometry, HomeScene, VariantLayout } from '@hometwin/scene-schema';

/** A new, empty single-floor home. */
export function emptyGeometry(floorId = 'floor-0'): HomeGeometry {
  return {
    schemaVersion: 1,
    floors: [
      {
        id: floorId,
        name: 'Ground floor',
        level: 0,
        elevation: 0,
        rooms: [],
        walls: [],
        openings: [],
      },
    ],
  };
}

export function emptyVariant(): VariantLayout {
  return { schemaVersion: 1, furniture: [], materials: [] };
}

export function composeScene(geometry: HomeGeometry, variant: VariantLayout): HomeScene {
  return { schemaVersion: 1, geometry, variant };
}

/** The room on the floor that contains a point, if any. */
export function roomAt(scene: HomeScene, floorId: string, p: P2): string | undefined {
  const floor = scene.geometry.floors.find((f) => f.id === floorId);
  return floor?.rooms.find((r) => pointInPolygon(p, r.outline))?.id;
}
