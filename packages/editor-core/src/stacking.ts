import type { FurnitureItem } from '@hometwin/scene-schema';
import { axesFromYaw, FLOOR_COVERING_HEIGHT, furnitureObb, verticalExtent } from './collision';
import type { P2 } from './geometry';

/**
 * Pieces standing on other furniture (M10): a lamp on a nightstand, a television on a TV unit.
 * A piece rests on the highest lower piece whose top is a plausible surface (between 0.3 and
 * 1.3 m) and holds its whole footprint (with a 5 cm overhang allowed). No schema change: the
 * resting height is the piece's position y.
 */

export const SUPPORT_MIN = 0.3;
export const SUPPORT_MAX = 1.3;
export const SUPPORT_OVERHANG = 0.05;

type Piece = Pick<FurnitureItem, 'id' | 'position' | 'rotationY' | 'dimensions' | 'scale'>;

function corners(item: Piece): P2[] {
  const o = furnitureObb(item);
  const ax = axesFromYaw(item.rotationY);
  return [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ].map(([sx = 0, sz = 0]) => ({
    x: o.center.x + sx * o.half.x * ax.x.x + sz * o.half.z * ax.z.x,
    z: o.center.z + sx * o.half.x * ax.x.z + sz * o.half.z * ax.z.z,
  }));
}

/** Whether `item`'s footprint lies on `base`'s top (with the allowed overhang). */
export function fitsOnTop(item: Piece, base: Piece): boolean {
  const o = furnitureObb(base);
  const ax = axesFromYaw(base.rotationY);
  return corners(item).every((p) => {
    const dx = p.x - o.center.x;
    const dz = p.z - o.center.z;
    const u = dx * ax.x.x + dz * ax.x.z;
    const v = dx * ax.z.x + dz * ax.z.z;
    return (
      Math.abs(u) <= o.half.x + SUPPORT_OVERHANG + 1e-9 &&
      Math.abs(v) <= o.half.z + SUPPORT_OVERHANG + 1e-9
    );
  });
}

/**
 * Top of the furniture `item` would rest on, among `others` (same floor), or undefined when it
 * stands on the floor. Pieces resting on something else are not supports (one level only), nor
 * are rugs, nor pieces smaller than the one placed on them.
 */
export function supportTop(item: Piece, others: readonly Piece[]): number | undefined {
  const area = (p: Piece) => p.dimensions.x * p.scale.x * p.dimensions.z * p.scale.z;
  let best: number | undefined;
  for (const o of others) {
    if (o.id === item.id) continue;
    const { bottom, top } = verticalExtent(o);
    if (top - bottom < FLOOR_COVERING_HEIGHT || bottom > 0.02) continue;
    if (top < SUPPORT_MIN || top > SUPPORT_MAX) continue;
    if (area(o) <= area(item) || !fitsOnTop(item, o)) continue;
    if (best === undefined || top > best) best = top;
  }
  return best === undefined ? undefined : Math.round(best * 1000) / 1000;
}

/**
 * Height a piece takes at its position: on top of a supporting piece, else its own base height
 * (the floor, or its catalogue mounting height for wall pieces).
 */
export function restingHeight(item: Piece, others: readonly Piece[], baseHeight: number): number {
  // Wall-mounted pieces keep their height (a wall unit is not "on" the worktop).
  if (baseHeight > 0) return baseHeight;
  return supportTop(item, others) ?? 0;
}
