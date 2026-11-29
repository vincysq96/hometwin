import type { FurnitureItem, HomeScene, Wall } from '@hometwin/scene-schema';
import { dot, type P2 } from './geometry';
import { pointAlongWall, wallDirection, wallPieces } from './walls';

/** Oriented bounding box on the floor plane. */
export interface Obb {
  center: P2;
  /** Half extents along the box's local X and Z axes. */
  half: { x: number; z: number };
  /** Local X axis in world space (unit). Local Z = perpendicular. */
  axisX: P2;
}

/** three.js yaw → local axes: +X → (cos, -sin), +Z → (sin, cos) on the XZ plane. */
export function axesFromYaw(yaw: number): { x: P2; z: P2 } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: { x: c, z: -s }, z: { x: s, z: c } };
}

export function furnitureObb(
  item: Pick<FurnitureItem, 'position' | 'rotationY' | 'dimensions' | 'scale'>,
): Obb {
  return {
    center: { x: item.position.x, z: item.position.z },
    half: { x: (item.dimensions.x * item.scale.x) / 2, z: (item.dimensions.z * item.scale.z) / 2 },
    axisX: axesFromYaw(item.rotationY).x,
  };
}

/** OBBs of the floor-touching solid pieces of a wall (door openings are passable). */
export function wallObbs(wall: Wall, openings: Parameters<typeof wallPieces>[1]): Obb[] {
  const dir = wallDirection(wall);
  return wallPieces(wall, openings)
    .filter((p) => p.bottom <= 1e-6)
    .map((p) => ({
      center: pointAlongWall(wall, (p.from + p.to) / 2),
      half: { x: (p.to - p.from) / 2, z: wall.thickness / 2 },
      axisX: dir,
    }));
}

function corners(b: Obb): P2[] {
  const ax = b.axisX;
  const az = { x: -ax.z, z: ax.x };
  const pts: P2[] = [];
  for (const [sx, sz] of [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ] as const) {
    pts.push({
      x: b.center.x + ax.x * b.half.x * sx + az.x * b.half.z * sz,
      z: b.center.z + ax.z * b.half.x * sx + az.z * b.half.z * sz,
    });
  }
  return pts;
}

/**
 * Separating Axis Theorem for two rectangles. Touching (zero-area contact within `tolerance`)
 * does not count as a collision, so furniture placed flush against a wall is fine.
 */
export function obbIntersects(a: Obb, b: Obb, tolerance = 1e-3): boolean {
  const ca = corners(a);
  const cb = corners(b);
  const axes: P2[] = [
    a.axisX,
    { x: -a.axisX.z, z: a.axisX.x },
    b.axisX,
    { x: -b.axisX.z, z: b.axisX.x },
  ];
  for (const axis of axes) {
    const pa = ca.map((p) => dot(p, axis));
    const pb = cb.map((p) => dot(p, axis));
    const overlap =
      Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb));
    if (overlap <= tolerance) return false;
  }
  return true;
}

export interface Collision {
  a: string;
  b: string;
  kind: 'furniture' | 'wall';
}

/** All furniture/furniture and furniture/wall overlaps on the same floor. */
export function findCollisions(scene: HomeScene): Collision[] {
  const out: Collision[] = [];
  const items = scene.variant.furniture;
  for (let i = 0; i < items.length; i++) {
    const a = items[i] as FurnitureItem;
    const oa = furnitureObb(a);
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j] as FurnitureItem;
      if (a.floorId === b.floorId && obbIntersects(oa, furnitureObb(b))) {
        out.push({ a: a.id, b: b.id, kind: 'furniture' });
      }
    }
    const floor = scene.geometry.floors.find((f) => f.id === a.floorId);
    for (const wall of floor?.walls ?? []) {
      if (wallObbs(wall, floor?.openings ?? []).some((w) => obbIntersects(oa, w))) {
        out.push({ a: a.id, b: wall.id, kind: 'wall' });
      }
    }
  }
  return out;
}

/** Ids of furniture involved in any collision (for highlighting). */
export function collidingIds(scene: HomeScene): Set<string> {
  const ids = new Set<string>();
  for (const c of findCollisions(scene)) {
    ids.add(c.a);
    if (c.kind === 'furniture') ids.add(c.b);
  }
  return ids;
}
