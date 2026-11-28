import type { HomeGeometry } from '@hometwin/scene-schema';

/** A wall as an oriented box in world space (metres, Y-up). */
export interface WallBox {
  id: string;
  /** Centre of the box. */
  position: [number, number, number];
  /** Yaw around +Y, radians. */
  rotationY: number;
  /** Box size: [length along the wall, height, thickness]. */
  size: [number, number, number];
}

/**
 * Converts plan walls into boxes for rendering. Openings are not cut yet (M1 splits walls into
 * segments around doors and windows); this is the M0 viewer smoke test of the scene pipeline.
 */
export function wallBoxes(geometry: HomeGeometry, floorIndex = 0): WallBox[] {
  const floor = geometry.floors[floorIndex];
  if (!floor) return [];
  return floor.walls.map((w) => {
    const dx = w.end.x - w.start.x;
    const dz = w.end.z - w.start.z;
    const length = Math.hypot(dx, dz);
    return {
      id: w.id,
      position: [
        (w.start.x + w.end.x) / 2,
        floor.elevation + w.height / 2,
        (w.start.z + w.end.z) / 2,
      ],
      // Box X axis is the wall direction. three.js yaw rotates +X towards -Z, hence the minus sign.
      rotationY: -Math.atan2(dz, dx),
      size: [length, w.height, w.thickness],
    };
  });
}

/** Axis-aligned bounds of all walls on a floor, used to frame the camera. */
export function floorBounds(geometry: HomeGeometry, floorIndex = 0) {
  const floor = geometry.floors[floorIndex];
  const xs = floor?.walls.flatMap((w) => [w.start.x, w.end.x]) ?? [];
  const zs = floor?.walls.flatMap((w) => [w.start.z, w.end.z]) ?? [];
  if (xs.length === 0) return { center: [0, 0, 0] as const, radius: 5 };
  const [minX, maxX, minZ, maxZ] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...zs),
    Math.max(...zs),
  ];
  return {
    center: [(minX + maxX) / 2, 0, (minZ + maxZ) / 2] as const,
    radius: Math.max(Math.hypot(maxX - minX, maxZ - minZ) / 2, 1),
  };
}

/**
 * Room outline as 2D shape points for a THREE.Shape that is then rotated -90deg around X to lie on
 * the floor. That rotation maps shape (x, y) to world (x, 0, -y), so plan z becomes shape -z.
 */
export function roomShapePoints(outline: readonly { x: number; z: number }[]): [number, number][] {
  return outline.map((p) => [p.x, -p.z]);
}
