import type { FurnitureItem, Wall } from '@hometwin/scene-schema';
import { add, dot, mm, projectOnSegment, scale, sub, type P2 } from './geometry';
import { wallNormal } from './walls';

export const snapToGrid = (v: number, step: number): number =>
  step > 0 ? mm(Math.round(v / step) * step) : v;

export const snapPointToGrid = (p: P2, step: number): P2 => ({
  x: snapToGrid(p.x, step),
  z: snapToGrid(p.z, step),
});

/** Snaps an angle to multiples of `step` radians (default 15°). */
export const snapAngle = (a: number, step = Math.PI / 12): number => Math.round(a / step) * step;

export interface WallSnap {
  wallId: string;
  position: P2;
  rotationY: number;
}

/**
 * If the item's footprint is within `threshold` of a wall face, returns the position and yaw that
 * put its back flush against that face, facing into the room (asset front = local +Z, ADR 0003).
 */
export function snapToWall(
  item: Pick<FurnitureItem, 'position' | 'dimensions' | 'scale'>,
  walls: readonly Wall[],
  threshold = 0.3,
): WallSnap | undefined {
  const p: P2 = { x: item.position.x, z: item.position.z };
  const halfDepth = (item.dimensions.z * item.scale.z) / 2;
  let best: (WallSnap & { gap: number }) | undefined;
  for (const wall of walls) {
    const proj = projectOnSegment(p, wall);
    if (proj.t <= 0 || proj.t >= 1) continue;
    let n = wallNormal(wall);
    if (dot(sub(p, proj.point), n) < 0) n = scale(n, -1); // face the item's side
    const gap = proj.distance - wall.thickness / 2 - halfDepth;
    if (Math.abs(gap) > threshold || (best && Math.abs(gap) >= Math.abs(best.gap))) continue;
    const position = add(proj.point, scale(n, wall.thickness / 2 + halfDepth));
    best = {
      wallId: wall.id,
      position: { x: mm(position.x), z: mm(position.z) },
      rotationY: Math.atan2(n.x, n.z),
      gap,
    };
  }
  if (!best) return undefined;
  const { gap: _gap, ...snap } = best;
  return snap;
}
