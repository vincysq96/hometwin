import type { Ceiling, Floor, HomeGeometry, Plane, Room } from '@hometwin/scene-schema';
import { ceilingRegion } from './ceiling';
import { centroid, pointInPolygon, signedArea, type P2 } from './geometry';

/**
 * Roofs from the attic ceilings (M10). Every room with a sloped ceiling and nothing built above it
 * gets a roof: one slab per ceiling plane, lying on the plane (the walls already rise to it),
 * `ROOF_THICKNESS` thick, reaching `ROOF_OVERHANG` beyond the outer face of the walls. Flat
 * ceilings get no roof. Pure plan geometry; the 3D view triangulates it.
 */

export const ROOF_THICKNESS = 0.25;
export const ROOF_OVERHANG = 0.3;

export interface RoofFace {
  key: string;
  /** Plan outline of the slab. */
  outline: P2[];
  /** Underside height above the floor's elevation: a·x + b·z + c (the ceiling plane). */
  plane: Plane;
  thickness: number;
}

export const isSloped = (ceiling: Ceiling): boolean =>
  ceiling.planes.some((p) => Math.abs(p.a) > 1e-6 || Math.abs(p.b) > 1e-6);

/**
 * The outline pushed outwards by `d` (mitred corners, any simple polygon). Works for both
 * orientations; consecutive collinear vertices keep their offset along the edge normal.
 */
export function offsetOutline(outline: readonly P2[], d: number): P2[] {
  const n = outline.length;
  const ccw = signedArea(outline) > 0;
  const normal = (a: P2, b: P2): P2 => {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    // Outward: right of the edge for counter-clockwise outlines (x right, z down in plan terms).
    return ccw ? { x: dz / l, z: -dx / l } : { x: -dz / l, z: dx / l };
  };
  return outline.map((p, i) => {
    const prev = outline[(i - 1 + n) % n] as P2;
    const next = outline[(i + 1) % n] as P2;
    const n1 = normal(prev, p);
    const n2 = normal(p, next);
    const bx = n1.x + n2.x;
    const bz = n1.z + n2.z;
    const dotn = bx * n1.x + bz * n1.z;
    // Miter: along the bisector, long enough to keep both edges `d` away (capped at 3d).
    const k = dotn > 1e-9 ? Math.min(d / dotn, 3 * d) : d;
    return dotn > 1e-9
      ? { x: p.x + bx * k, z: p.z + bz * k }
      : { x: p.x + n1.x * d, z: p.z + n1.z * d };
  });
}

/** Rooms with a sloped ceiling and no room of a higher floor over them. */
export function roofedRooms(geometry: HomeGeometry, floor: Floor): Room[] {
  const higher = geometry.floors.filter((f) => f.elevation > floor.elevation + 1e-6);
  return floor.rooms.filter((room) => {
    if (!isSloped(room.ceiling)) return false;
    const c = centroid(room.outline);
    return !higher.some((f) => f.rooms.some((r) => pointInPolygon(c, r.outline)));
  });
}

/** Roof slabs of a floor: one per ceiling plane of each roofed room. */
export function roofFaces(
  geometry: HomeGeometry,
  floor: Floor,
  overhang = ROOF_OVERHANG,
  thickness = ROOF_THICKNESS,
): RoofFace[] {
  return roofedRooms(geometry, floor).flatMap((room) => {
    // Outer face of the walls along the room (the thickest one decides), plus the overhang.
    const along = floor.walls.filter((w) =>
      room.outline.some((p) => Math.hypot(p.x - w.start.x, p.z - w.start.z) < 0.05),
    );
    const wall = Math.max(0.1, ...along.map((w) => w.thickness));
    const eaves = offsetOutline(room.outline, wall / 2 + overhang);
    return room.ceiling.planes.flatMap((plane, i) => {
      const outline = ceilingRegion(room.ceiling, eaves, i);
      return outline.length >= 3
        ? [{ key: `${room.id}-roof-${i.toString()}`, outline, plane, thickness }]
        : [];
    });
  });
}
