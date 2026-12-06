import type { FurnitureItem, HomeScene, Wall } from '@hometwin/scene-schema';
import { heightAt } from './ceiling';
import { dot, pointInPolygon, type P2 } from './geometry';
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
  /** 'ceiling': the item is taller than the (sloped) ceiling above it; `b` is the room id. */
  kind: 'furniture' | 'wall' | 'ceiling';
}

/** Room whose ceiling is lower than the item's top somewhere over its footprint. The ceiling is
 *  the lowest of planes (a concave function), so its minimum over the footprint is at a corner. */
function ceilingClash(
  item: FurnitureItem,
  rooms: HomeScene['geometry']['floors'][number]['rooms'],
) {
  const top = item.position.y + item.dimensions.y * item.scale.y;
  const centre = { x: item.position.x, z: item.position.z };
  const room = rooms.find((r) => pointInPolygon(centre, r.outline));
  if (!room) return undefined;
  const low = Math.min(...corners(furnitureObb(item)).map((q) => heightAt(room.ceiling, q)));
  return top > low + 1e-3 ? room.id : undefined;
}

/** Pieces thinner than this are floor coverings (rugs): furniture stands on them (M9). */
export const FLOOR_COVERING_HEIGHT = 0.03;

/** Bottom and top of a piece above its floor. */
export function verticalExtent(item: Pick<FurnitureItem, 'position' | 'dimensions' | 'scale'>): {
  bottom: number;
  top: number;
} {
  return { bottom: item.position.y, top: item.position.y + item.dimensions.y * item.scale.y };
}

/**
 * Whether two pieces can occupy the same spot on the plan: one above the other (a wall unit over
 * a base unit, a hood over the hob), or one of them a rug.
 */
export function stacksWith(
  a: Pick<FurnitureItem, 'position' | 'dimensions' | 'scale'>,
  b: Pick<FurnitureItem, 'position' | 'dimensions' | 'scale'>,
  tolerance = 1e-3,
): boolean {
  const ea = verticalExtent(a);
  const eb = verticalExtent(b);
  if (ea.top - ea.bottom < FLOOR_COVERING_HEIGHT || eb.top - eb.bottom < FLOOR_COVERING_HEIGHT)
    return true;
  return Math.min(ea.top, eb.top) - Math.max(ea.bottom, eb.bottom) <= tolerance;
}

/** All furniture/furniture and furniture/wall overlaps on the same floor, and furniture taller
 *  than the ceiling above it (attics). Pieces collide only if they also overlap in height. */
export function findCollisions(scene: HomeScene): Collision[] {
  const out: Collision[] = [];
  const items = scene.variant.furniture;
  for (let i = 0; i < items.length; i++) {
    const a = items[i] as FurnitureItem;
    const oa = furnitureObb(a);
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j] as FurnitureItem;
      if (a.floorId === b.floorId && !stacksWith(a, b) && obbIntersects(oa, furnitureObb(b))) {
        out.push({ a: a.id, b: b.id, kind: 'furniture' });
      }
    }
    const floor = scene.geometry.floors.find((f) => f.id === a.floorId);
    const clash = ceilingClash(a, floor?.rooms ?? []);
    if (clash) out.push({ a: a.id, b: clash, kind: 'ceiling' });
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
