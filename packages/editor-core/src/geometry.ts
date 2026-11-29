/** Plane geometry on the floor (XZ) plane, metres. See ADR 0003. */

export interface P2 {
  x: number;
  z: number;
}

export const EPS = 1e-9;

export const add = (a: P2, b: P2): P2 => ({ x: a.x + b.x, z: a.z + b.z });
export const sub = (a: P2, b: P2): P2 => ({ x: a.x - b.x, z: a.z - b.z });
export const scale = (a: P2, k: number): P2 => ({ x: a.x * k, z: a.z * k });
export const dot = (a: P2, b: P2): number => a.x * b.x + a.z * b.z;
export const cross = (a: P2, b: P2): number => a.x * b.z - a.z * b.x;
export const length = (a: P2): number => Math.hypot(a.x, a.z);
export const distance = (a: P2, b: P2): number => length(sub(a, b));

export function normalize(a: P2): P2 {
  const l = length(a);
  return l < EPS ? { x: 0, z: 0 } : scale(a, 1 / l);
}

/** Left-hand perpendicular as seen from above (+Y): rotates +X to -Z... (x, z) -> (z, -x). */
export const perp = (a: P2): P2 => ({ x: a.z, z: -a.x });

/** Rounds to millimetres, the precision we store (avoids float noise in documents). */
export const mm = (v: number): number => Math.round(v * 1000) / 1000;
export const roundP = (p: P2): P2 => ({ x: mm(p.x), z: mm(p.z) });

/** Signed area (shoelace on x,z). Sign depends on winding; use Math.abs for the area. */
export function signedArea(poly: readonly P2[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as P2;
    const b = poly[(i + 1) % poly.length] as P2;
    s += a.x * b.z - b.x * a.z;
  }
  return s / 2;
}

export const polygonArea = (poly: readonly P2[]): number => Math.abs(signedArea(poly));

export function centroid(poly: readonly P2[]): P2 {
  const a = signedArea(poly);
  if (Math.abs(a) < EPS) {
    const n = poly.length || 1;
    return {
      x: poly.reduce((s, p) => s + p.x, 0) / n,
      z: poly.reduce((s, p) => s + p.z, 0) / n,
    };
  }
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i] as P2;
    const q = poly[(i + 1) % poly.length] as P2;
    const f = p.x * q.z - q.x * p.z;
    cx += (p.x + q.x) * f;
    cz += (p.z + q.z) * f;
  }
  return { x: cx / (6 * a), z: cz / (6 * a) };
}

/** Ray-casting point-in-polygon (boundary points may go either way). */
export function pointInPolygon(p: P2, poly: readonly P2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as P2;
    const b = poly[j] as P2;
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

export interface Segment {
  start: P2;
  end: P2;
}

/** Closest point on a segment and its parameter t in [0, 1]. */
export function projectOnSegment(p: P2, s: Segment): { point: P2; t: number; distance: number } {
  const d = sub(s.end, s.start);
  const len2 = dot(d, d);
  const t = len2 < EPS ? 0 : Math.min(1, Math.max(0, dot(sub(p, s.start), d) / len2));
  const point = add(s.start, scale(d, t));
  return { point, t, distance: distance(p, point) };
}

export function rectangle(origin: P2, width: number, depth: number): P2[] {
  return [
    origin,
    { x: origin.x + width, z: origin.z },
    { x: origin.x + width, z: origin.z + depth },
    { x: origin.x, z: origin.z + depth },
  ];
}

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export function bounds(points: readonly P2[]): Bounds | undefined {
  if (points.length === 0) return undefined;
  return {
    minX: Math.min(...points.map((p) => p.x)),
    maxX: Math.max(...points.map((p) => p.x)),
    minZ: Math.min(...points.map((p) => p.z)),
    maxZ: Math.max(...points.map((p) => p.z)),
  };
}

/** Normalises an angle to (-PI, PI]. */
export function normalizeAngle(a: number): number {
  let r = a % (2 * Math.PI);
  if (r <= -Math.PI) r += 2 * Math.PI;
  if (r > Math.PI) r -= 2 * Math.PI;
  return r;
}
