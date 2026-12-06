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

/**
 * Kitchen runs (M9): once a piece is against a wall, slides it along that wall so its side is
 * flush with a neighbour's side when the gap between them is within `threshold`. Neighbours are
 * pieces with the same yaw whose backs are on the same line; returns the snapped position.
 */
export function snapToNeighbour(
  item: Pick<FurnitureItem, 'id' | 'position' | 'rotationY' | 'dimensions' | 'scale'>,
  others: readonly Pick<FurnitureItem, 'id' | 'position' | 'rotationY' | 'dimensions' | 'scale'>[],
  threshold = 0.1,
): P2 | undefined {
  const along = { x: Math.cos(item.rotationY), z: -Math.sin(item.rotationY) }; // local +X
  const across = { x: Math.sin(item.rotationY), z: Math.cos(item.rotationY) }; // local +Z (front)
  const p: P2 = { x: item.position.x, z: item.position.z };
  const half = (item.dimensions.x * item.scale.x) / 2;
  const back = dot(p, across) - (item.dimensions.z * item.scale.z) / 2;
  let best: { shift: number } | undefined;
  for (const o of others) {
    if (o.id === item.id) continue;
    const dyaw = Math.abs(
      Math.atan2(Math.sin(o.rotationY - item.rotationY), Math.cos(o.rotationY - item.rotationY)),
    );
    if (dyaw > 1e-3) continue;
    const q: P2 = { x: o.position.x, z: o.position.z };
    const oBack = dot(q, across) - (o.dimensions.z * o.scale.z) / 2;
    if (Math.abs(oBack - back) > 0.02) continue;
    const oHalf = (o.dimensions.x * o.scale.x) / 2;
    const d = dot(sub(q, p), along); // neighbour centre along the run
    // Shift that makes the facing sides touch: to the neighbour's left or right side.
    const shift = d > 0 ? d - oHalf - half : d + oHalf + half;
    if (Math.abs(shift) > threshold) continue;
    if (!best || Math.abs(shift) < Math.abs(best.shift)) best = { shift };
  }
  if (!best) return undefined;
  const moved = add(p, scale(along, best.shift));
  return { x: mm(moved.x), z: mm(moved.z) };
}
