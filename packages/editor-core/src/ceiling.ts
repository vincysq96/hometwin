import type { Ceiling, CeilingPreset, Plane, Room, Wall } from '@hometwin/scene-schema';
import type { P2 } from './geometry';

/**
 * Ceilings (scene schema v2, ADR 0017). A ceiling is a set of planes; its height above the floor at
 * a point is the LOWEST plane there. Flat, single-slope (shed) and gable ceilings are presets that
 * generate planes; extra planes can only lower the ceiling. All maths is exact (no sampling):
 * areas and volumes come from clipping the room polygon by half-planes.
 */

const EPS = 1e-9;

export const planeAt = (p: Plane, q: P2): number => p.a * q.x + p.b * q.z + p.c;

export function heightAt(ceiling: Ceiling, q: P2): number {
  return Math.min(...ceiling.planes.map((p) => planeAt(p, q)));
}

export function flatCeiling(height: number): Ceiling {
  return { planes: [{ a: 0, b: 0, c: height }], preset: { kind: 'flat', height } };
}

/** Highest point of the ceiling over the room (for walls, clearance checks, the 3D view). */
export function maxHeight(ceiling: Ceiling, outline: readonly P2[]): number {
  return Math.max(...outlineBreakpoints(ceiling, outline).map((q) => heightAt(ceiling, q)));
}

/** Lowest point of the ceiling over the room. */
export function minHeight(ceiling: Ceiling, outline: readonly P2[]): number {
  return Math.min(...outline.map((q) => heightAt(ceiling, q)));
}

/** The flat height when the ceiling is flat (one horizontal plane), else undefined. */
export function flatHeight(ceiling: Ceiling): number | undefined {
  const [p, ...rest] = ceiling.planes;
  return rest.length === 0 && Math.abs(p.a) < EPS && Math.abs(p.b) < EPS ? p.c : undefined;
}

const project = (outline: readonly P2[], ux: number, uz: number) => {
  const t = outline.map((q) => q.x * ux + q.z * uz);
  return { min: Math.min(...t), max: Math.max(...t) };
};

/** Single slope rising in direction `riseAngle` (radians, 0 = +X): `low` at the lowest edge of
 *  the room, `high` at the opposite one. */
export function shedCeiling(
  outline: readonly P2[],
  low: number,
  high: number,
  riseAngle: number,
): Ceiling {
  const ux = Math.cos(riseAngle);
  const uz = Math.sin(riseAngle);
  const { min, max } = project(outline, ux, uz);
  const k = max - min > EPS ? (high - low) / (max - min) : 0;
  return {
    planes: [{ a: k * ux, b: k * uz, c: low - k * min }],
    preset: { kind: 'shed', lowHeight: low, highHeight: high, riseAngle },
  };
}

/** Gable: ridge line in direction `ridgeAngle` (0 = along +X) at `ridgeOffset` (fraction of the
 *  room's width across the ridge, 0 = centred); `eave` at both outer sides (the knee walls). */
export function gableCeiling(
  outline: readonly P2[],
  eave: number,
  ridge: number,
  ridgeAngle: number,
  ridgeOffset = 0,
): Ceiling {
  const nx = -Math.sin(ridgeAngle);
  const nz = Math.cos(ridgeAngle);
  const { min, max } = project(outline, nx, nz);
  const r = (min + max) / 2 + ridgeOffset * (max - min);
  const k1 = r - min > EPS ? (ridge - eave) / (r - min) : 0;
  const k2 = max - r > EPS ? (ridge - eave) / (max - r) : 0;
  return {
    planes: [
      { a: k1 * nx, b: k1 * nz, c: eave - k1 * min }, // rises from the `min` side to the ridge
      { a: -k2 * nx, b: -k2 * nz, c: eave + k2 * max }, // falls from the ridge to the `max` side
    ],
    preset: { kind: 'gable', eaveHeight: eave, ridgeHeight: ridge, ridgeAngle, ridgeOffset },
  };
}

/** Recomputes a preset's planes for a (possibly changed) outline; custom ceilings are kept. */
export function applyPreset(
  preset: CeilingPreset,
  outline: readonly P2[],
  current: Ceiling,
): Ceiling {
  switch (preset.kind) {
    case 'flat':
      return flatCeiling(preset.height);
    case 'shed':
      return shedCeiling(outline, preset.lowHeight, preset.highHeight, preset.riseAngle);
    case 'gable':
      return gableCeiling(
        outline,
        preset.eaveHeight,
        preset.ridgeHeight,
        preset.ridgeAngle,
        preset.ridgeOffset,
      );
    case 'custom':
      return { ...current, preset };
  }
}

// ------------------------------------------------------------------ polygon clipping and moments

type Poly = P2[];

/** Sutherland–Hodgman: keeps the part of `poly` where f(q) = a·x + b·z + c ≥ 0. Works for any
 *  simple polygon (concave ones may yield degenerate edges, which have zero area). */
export function clipHalfPlane(poly: readonly P2[], a: number, b: number, c: number): Poly {
  const out: Poly = [];
  const f = (q: P2) => a * q.x + b * q.z + c;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i] as P2;
    const q = poly[(i + 1) % poly.length] as P2;
    const fp = f(p);
    const fq = f(q);
    if (fp >= 0) out.push(p);
    if (fp >= 0 !== fq >= 0) {
      const t = fp / (fp - fq);
      out.push({ x: p.x + t * (q.x - p.x), z: p.z + t * (q.z - p.z) });
    }
  }
  return out;
}

/** Area and first moments (∫x dA, ∫z dA) of a polygon, orientation-independent. */
function moments(poly: readonly P2[]): { area: number; sx: number; sz: number } {
  let a2 = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i] as P2;
    const q = poly[(i + 1) % poly.length] as P2;
    const cross = p.x * q.z - q.x * p.z;
    a2 += cross;
    cx += (p.x + q.x) * cross;
    cz += (p.z + q.z) * cross;
  }
  const s = Math.sign(a2) || 1;
  return { area: (s * a2) / 2, sx: (s * cx) / 6, sz: (s * cz) / 6 };
}

/** Part of `outline` where plane i is the lowest one and the height is ≥ 0 (any polygon: the
 *  room's outline for its ceiling patches, a skylight or stairwell for the hole in a patch). */
export function ceilingRegion(ceiling: Ceiling, outline: readonly P2[], i: number): Poly {
  const pi = ceiling.planes[i] as Plane;
  let poly: Poly = [...outline];
  ceiling.planes.forEach((pj, j) => {
    if (j === i || poly.length < 3) return;
    // Keep where pj ≥ pi (pi is the lowest). Boundaries where two planes tie have zero area.
    poly = clipHalfPlane(poly, pj.a - pi.a, pj.b - pi.b, pj.c - pi.c);
  });
  return poly.length >= 3 ? clipHalfPlane(poly, pi.a, pi.b, pi.c) : [];
}

export interface CeilingMetrics {
  /** Floor area of the room (m²). */
  floorArea: number;
  /** Area where the ceiling is at least `threshold` high (m²), 1.50 m by default. */
  areaAbove: number;
  threshold: number;
  /** Volume under the ceiling (m³). */
  volume: number;
  /** Volume / floor area (m). */
  averageHeight: number;
  minHeight: number;
  maxHeight: number;
}

/**
 * Exact figures for a room under its ceiling. The 1.50 m threshold is the one Italian rules on
 * habitable attics refer to; shown as information only (no compliance check, M6 decision).
 */
export function ceilingMetrics(
  ceiling: Ceiling,
  outline: readonly P2[],
  threshold = 1.5,
): CeilingMetrics {
  const floorArea = moments(outline).area;
  let volume = 0;
  ceiling.planes.forEach((p, i) => {
    const m = moments(ceilingRegion(ceiling, outline, i));
    volume += p.a * m.sx + p.b * m.sz + p.c * m.area;
  });
  let above: Poly = [...outline];
  for (const p of ceiling.planes) {
    if (above.length < 3) break;
    above = clipHalfPlane(above, p.a, p.b, p.c - threshold);
  }
  return {
    floorArea,
    areaAbove: above.length >= 3 ? moments(above).area : 0,
    threshold,
    volume,
    averageHeight: floorArea > EPS ? volume / floorArea : 0,
    minHeight: minHeight(ceiling, outline),
    maxHeight: maxHeight(ceiling, outline),
  };
}

// ------------------------------------------------------------------ walls under sloped ceilings

export interface ProfilePoint {
  /** Distance along the wall from its start (m). */
  t: number;
  /** Height of the wall top above the floor (m). */
  h: number;
}

/** Points of the outline where the lowest plane may change: vertices plus edge crossings. */
function outlineBreakpoints(ceiling: Ceiling, outline: readonly P2[]): P2[] {
  const pts: P2[] = [...outline];
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i] as P2;
    const q = outline[(i + 1) % outline.length] as P2;
    for (const t of crossings(ceiling, p, q)) pts.push(lerp(p, q, t));
  }
  return pts;
}

const lerp = (p: P2, q: P2, t: number): P2 => ({
  x: p.x + t * (q.x - p.x),
  z: p.z + t * (q.z - p.z),
});

/** Parameters t in (0, 1) where two planes are equal along the segment p→q. */
function crossings(ceiling: Ceiling, p: P2, q: P2): number[] {
  const ts: number[] = [];
  const ps = ceiling.planes;
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const pi = ps[i] as Plane;
      const pj = ps[j] as Plane;
      const d0 = planeAt(pi, p) - planeAt(pj, p);
      const d1 = planeAt(pi, q) - planeAt(pj, q);
      if (Math.abs(d0 - d1) > EPS) {
        const t = d0 / (d0 - d1);
        if (t > EPS && t < 1 - EPS) ts.push(t);
      }
    }
  }
  return ts;
}

/** Height profile of the ceiling along p→q: a concave polyline (lower envelope of the planes). */
export function profileAlong(ceiling: Ceiling, p: P2, q: P2): ProfilePoint[] {
  const len = Math.hypot(q.x - p.x, q.z - p.z);
  const ts = [0, 1, ...crossings(ceiling, p, q)].sort((a, b) => a - b);
  const out: ProfilePoint[] = [];
  for (const t of ts) {
    const pt = { t: t * len, h: heightAt(ceiling, lerp(p, q, t)) };
    const last = out[out.length - 1];
    if (!last || pt.t - last.t > 1e-6) out.push(pt);
  }
  // Drop collinear points (keeps profiles minimal and stable).
  return out.filter((pt, i) => {
    const a = out[i - 1];
    const b = out[i + 1];
    if (!a || !b) return true;
    const expected = a.h + ((b.h - a.h) * (pt.t - a.t)) / (b.t - a.t);
    return Math.abs(expected - pt.h) > 1e-6;
  });
}

/** Distance from point q to segment a-b, and the projection parameter. */
function onSegment(q: P2, a: P2, b: P2): { dist: number; t: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 > EPS ? ((q.x - a.x) * dx + (q.z - a.z) * dz) / l2 : 0;
  const c = Math.min(1, Math.max(0, t));
  return { dist: Math.hypot(q.x - (a.x + c * dx), q.z - (a.z + c * dz)), t };
}

/** Rooms whose outline runs along the wall (the ceilings the wall must reach). */
export function roomsAlongWall(wall: Wall, rooms: readonly Room[], tolerance = 0.06): Room[] {
  return rooms.filter((room) =>
    room.outline.some((a, i) => {
      const b = room.outline[(i + 1) % room.outline.length] as P2;
      // The wall's midpoint lies on this room edge and both are parallel.
      const mid = lerp(wall.start, wall.end, 0.5);
      const { dist, t } = onSegment(mid, a, b);
      if (dist > tolerance || t < -0.01 || t > 1.01) return false;
      const wx = wall.end.x - wall.start.x;
      const wz = wall.end.z - wall.start.z;
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const cross = Math.abs(wx * ez - wz * ex) / (Math.hypot(wx, wz) * Math.hypot(ex, ez) || 1);
      return cross < 0.02;
    }),
  );
}

/**
 * The wall's top along its length: it reaches the ceiling of the room(s) it bounds (the higher
 * one where two rooms with different ceilings meet). A wall bounding no room keeps its `height`.
 */
export function wallTopProfile(wall: Wall, rooms: readonly Room[]): ProfilePoint[] {
  const len = Math.hypot(wall.end.x - wall.start.x, wall.end.z - wall.start.z);
  const adjacent = roomsAlongWall(wall, rooms);
  if (adjacent.length === 0) {
    return [
      { t: 0, h: wall.height },
      { t: len, h: wall.height },
    ];
  }
  const profiles = adjacent.map((r) => profileAlong(r.ceiling, wall.start, wall.end));
  if (profiles.length === 1) return profiles[0] as ProfilePoint[];
  // Upper envelope of several concave polylines: evaluate at all breakpoints and pairwise crossings.
  const at = (pr: ProfilePoint[], t: number) => {
    for (let i = 1; i < pr.length; i++) {
      const a = pr[i - 1] as ProfilePoint;
      const b = pr[i] as ProfilePoint;
      if (t <= b.t + 1e-9) return a.h + ((b.h - a.h) * (t - a.t)) / (b.t - a.t || 1);
    }
    return (pr[pr.length - 1] as ProfilePoint).h;
  };
  const ts = new Set<number>(profiles.flatMap((pr) => pr.map((p) => p.t)));
  const sorted = [...ts].sort((a, b) => a - b);
  for (let k = 1; k < sorted.length; k++) {
    const t0 = sorted[k - 1] as number;
    const t1 = sorted[k] as number;
    for (let i = 0; i < profiles.length; i++) {
      for (let j = i + 1; j < profiles.length; j++) {
        const d0 = at(profiles[i] as ProfilePoint[], t0) - at(profiles[j] as ProfilePoint[], t0);
        const d1 = at(profiles[i] as ProfilePoint[], t1) - at(profiles[j] as ProfilePoint[], t1);
        if (d0 * d1 < 0) ts.add(t0 + ((t1 - t0) * d0) / (d0 - d1));
      }
    }
  }
  return [...ts]
    .sort((a, b) => a - b)
    .map((t) => ({ t, h: Math.max(...profiles.map((pr) => at(pr, t))) }));
}

/** Wall height at a distance along it (e.g. to check that an opening fits under a slope). */
export function wallHeightAt(profile: readonly ProfilePoint[], t: number): number {
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1] as ProfilePoint;
    const b = profile[i] as ProfilePoint;
    if (t <= b.t + 1e-9) return a.h + ((b.h - a.h) * (t - a.t)) / (b.t - a.t || 1);
  }
  return (profile[profile.length - 1] as ProfilePoint).h;
}
