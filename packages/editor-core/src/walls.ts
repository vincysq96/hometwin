import type { Opening, Wall } from '@hometwin/scene-schema';
import { distance, normalize, perp, sub, type P2 } from './geometry';

export const wallLength = (w: Pick<Wall, 'start' | 'end'>): number => distance(w.start, w.end);

/** Unit vector from start to end. */
export const wallDirection = (w: Pick<Wall, 'start' | 'end'>): P2 => normalize(sub(w.end, w.start));

/** Unit normal pointing to the left of start→end as seen from above. */
export const wallNormal = (w: Pick<Wall, 'start' | 'end'>): P2 => perp(wallDirection(w));

/**
 * A solid piece of a wall, as an interval along the wall [from, to] (metres from `start`) and a
 * vertical interval [bottom, top] (metres from the floor). Rendering extrudes each piece as a box;
 * collision detection uses the pieces that touch the floor.
 */
export interface WallPiece {
  from: number;
  to: number;
  bottom: number;
  top: number;
}

/**
 * Splits a wall into solid pieces around its openings. Openings are clamped to the wall; overlapping
 * openings are merged per column so no piece has negative size.
 */
export function wallPieces(wall: Wall, openings: readonly Opening[]): WallPiece[] {
  const len = wallLength(wall);
  const holes = openings
    .filter((o) => o.wallId === wall.id)
    .map((o) => ({
      from: Math.max(0, o.offset),
      to: Math.min(len, o.offset + o.width),
      bottom: Math.max(0, o.sillHeight),
      top: Math.min(wall.height, o.sillHeight + o.height),
    }))
    .filter((h) => h.to - h.from > 1e-6 && h.top - h.bottom > 1e-6)
    .sort((a, b) => a.from - b.from);

  const pieces: WallPiece[] = [];
  let cursor = 0;
  for (const h of holes) {
    if (h.from > cursor) pieces.push({ from: cursor, to: h.from, bottom: 0, top: wall.height });
    const from = Math.max(cursor, h.from);
    if (h.to > from) {
      if (h.bottom > 0) pieces.push({ from, to: h.to, bottom: 0, top: h.bottom });
      if (h.top < wall.height) pieces.push({ from, to: h.to, bottom: h.top, top: wall.height });
    }
    cursor = Math.max(cursor, h.to);
  }
  if (cursor < len) pieces.push({ from: cursor, to: len, bottom: 0, top: wall.height });
  return pieces;
}

/** World-space centre of an along-wall interval (on the wall's centre line). */
export function pointAlongWall(wall: Pick<Wall, 'start' | 'end'>, distanceFromStart: number): P2 {
  const d = wallDirection(wall);
  return { x: wall.start.x + d.x * distanceFromStart, z: wall.start.z + d.z * distanceFromStart };
}

/** Yaw (three.js convention, ADR 0003) that maps local +X onto the wall direction. */
export function wallYaw(wall: Pick<Wall, 'start' | 'end'>): number {
  const d = wallDirection(wall);
  return -Math.atan2(d.z, d.x);
}
