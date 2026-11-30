import type { Beam, Ceiling, Plane, Skylight, Stair } from '@hometwin/scene-schema';
import { heightAt, planeAt, profileAlong } from './ceiling';
import { centroid, mm, pointInPolygon, polygonArea, type P2 } from './geometry';

/**
 * Pure generators for exposed beams, skylights and stairs (scene schema v2, ADR 0017). They
 * produce schema objects (beams) or render-ready geometry (stair steps); the editor stores the
 * parameters and regenerates, so nothing here depends on the UI or three.js.
 */

const EPS = 1e-9;

/** The parts of a room the generators need (any outline, not only schema tuples). */
export interface RoomShape {
  outline: readonly P2[];
  ceiling: Ceiling;
}

// ------------------------------------------------------------------------------------ beams

/** Parameters t of the intersections of the infinite line p + t·d with the outline's edges. */
function lineCrossings(outline: readonly P2[], p: P2, d: P2): number[] {
  const ts: number[] = [];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i] as P2;
    const b = outline[(i + 1) % outline.length] as P2;
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const den = d.x * ez - d.z * ex;
    if (Math.abs(den) < EPS) continue;
    const t = ((a.x - p.x) * ez - (a.z - p.z) * ex) / den;
    const u = ((a.x - p.x) * d.z - (a.z - p.z) * d.x) / den;
    if (u >= -EPS && u < 1 - EPS) ts.push(t);
  }
  return ts.sort((x, y) => x - y);
}

/** Pieces of the line inside the polygon (a concave room can give several). */
function insideSegments(outline: readonly P2[], p: P2, d: P2): [P2, P2][] {
  const ts = lineCrossings(outline, p, d);
  const out: [P2, P2][] = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    const t0 = ts[i] as number;
    const t1 = ts[i + 1] as number;
    const mid = { x: p.x + d.x * ((t0 + t1) / 2), z: p.z + d.z * ((t0 + t1) / 2) };
    if (t1 - t0 > 0.05 && pointInPolygon(mid, outline)) {
      out.push([
        { x: p.x + d.x * t0, z: p.z + d.z * t0 },
        { x: p.x + d.x * t1, z: p.z + d.z * t1 },
      ]);
    }
  }
  return out;
}

export interface BeamSize {
  width: number;
  height: number;
}

/** Splits a plan segment where the ceiling changes slope, so each beam stays straight under it.
 *  Beams sit with their top against the ceiling (centre = ceiling − height/2). */
function beamsUnderCeiling(
  ceiling: Ceiling,
  a: P2,
  b: P2,
  size: BeamSize,
  id: (n: number) => string,
  first: number,
): Beam[] {
  const prof = profileAlong(ceiling, a, b);
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const at = (t: number): P2 => ({
    x: a.x + ((b.x - a.x) * t) / len,
    z: a.z + ((b.z - a.z) * t) / len,
  });
  const beams: Beam[] = [];
  for (let i = 1; i < prof.length; i++) {
    const p0 = prof[i - 1] as { t: number; h: number };
    const p1 = prof[i] as { t: number; h: number };
    const s = at(p0.t);
    const e = at(p1.t);
    beams.push({
      id: id(first + beams.length),
      start: { x: mm(s.x), y: mm(p0.h - size.height / 2), z: mm(s.z) },
      end: { x: mm(e.x), y: mm(p1.h - size.height / 2), z: mm(e.z) },
      width: size.width,
      height: size.height,
    });
  }
  return beams;
}

/**
 * Parallel beams across the room in direction `angle` (radians, 0 = along +X), every `spacing`
 * metres, following the ceiling: rafters under a slope, regular beams under a flat ceiling.
 * The first beam is half a spacing from the room's edge.
 */
export function beamsAcross(
  room: RoomShape,
  angle: number,
  spacing: number,
  size: BeamSize,
  id: (n: number) => string,
): Beam[] {
  const d = { x: Math.cos(angle), z: Math.sin(angle) };
  const n = { x: -d.z, z: d.x };
  const offsets = room.outline.map((q) => q.x * n.x + q.z * n.z);
  const lo = Math.min(...offsets);
  const hi = Math.max(...offsets);
  const beams: Beam[] = [];
  for (let o = lo + spacing / 2; o < hi - EPS; o += spacing) {
    const p = { x: n.x * o, z: n.z * o };
    for (const [a, b] of insideSegments(room.outline, p, d)) {
      beams.push(...beamsUnderCeiling(room.ceiling, a, b, size, id, beams.length));
    }
  }
  return beams;
}

/** Direction (radians) of steepest rise of a plane, or undefined for a flat one. */
export function slopeAngle(p: Plane): number | undefined {
  return Math.hypot(p.a, p.b) < EPS ? undefined : Math.atan2(p.b, p.a);
}

/** The ridge beam of a gable ceiling (along the ridge, at the ridge height), clipped to the room. */
export function ridgeBeam(room: RoomShape, size: BeamSize, id: (n: number) => string): Beam[] {
  const preset = room.ceiling.preset;
  if (preset.kind !== 'gable') return [];
  const d = { x: Math.cos(preset.ridgeAngle), z: Math.sin(preset.ridgeAngle) };
  const n = { x: -d.z, z: d.x };
  const offs = room.outline.map((q) => q.x * n.x + q.z * n.z);
  const lo = Math.min(...offs);
  const hi = Math.max(...offs);
  const r = (lo + hi) / 2 + preset.ridgeOffset * (hi - lo);
  const beams: Beam[] = [];
  for (const [a, b] of insideSegments(room.outline, { x: n.x * r, z: n.z * r }, d)) {
    beams.push(...beamsUnderCeiling(room.ceiling, a, b, size, id, beams.length));
  }
  return beams;
}

// ------------------------------------------------------------------------------------ skylights

export interface SkylightPose {
  /** Centre in world coordinates (y = height above the floor). */
  center: { x: number; y: number; z: number };
  /** Unit normal of the ceiling plane there, pointing down into the room. */
  normal: { x: number; y: number; z: number };
  /** Tilt from horizontal (radians). */
  tilt: number;
  /** Direction of steepest rise in plan (radians), undefined on a flat ceiling. */
  riseAngle: number | undefined;
}

/** Where a skylight sits: on the lowest ceiling plane at its centre. */
export function skylightPose(ceiling: Ceiling, sky: Pick<Skylight, 'center'>): SkylightPose {
  const h = heightAt(ceiling, sky.center);
  const plane = ceiling.planes.reduce((best, p) =>
    planeAt(p, sky.center) < planeAt(best, sky.center) - EPS ? p : best,
  );
  const len = Math.hypot(plane.a, plane.b, 1);
  return {
    center: { x: sky.center.x, y: h, z: sky.center.z },
    normal: { x: plane.a / len, y: -1 / len, z: plane.b / len },
    tilt: Math.atan(Math.hypot(plane.a, plane.b)),
    riseAngle: slopeAngle(plane),
  };
}

/** Standard roof-window sizes (width × length along the slope, metres). */
export const SKYLIGHT_SIZES: readonly { width: number; length: number }[] = [
  { width: 0.55, length: 0.78 },
  { width: 0.66, length: 1.18 },
  { width: 0.78, length: 0.98 },
  { width: 0.78, length: 1.18 },
  { width: 1.14, length: 1.18 },
];

/** Problems with a skylight's placement (shown as warnings, never blocking). */
export function skylightIssues(
  room: RoomShape,
  sky: Skylight,
): ('outside-room' | 'crosses-ridge')[] {
  const issues: ('outside-room' | 'crosses-ridge')[] = [];
  const c = Math.cos(sky.rotation);
  const s = Math.sin(sky.rotation);
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([u, v]) => ({
    x: sky.center.x + ((u as number) * sky.width * c) / 2 - ((v as number) * sky.length * s) / 2,
    z: sky.center.z + ((u as number) * sky.width * s) / 2 + ((v as number) * sky.length * c) / 2,
  }));
  if (!corners.every((q) => pointInPolygon(q, room.outline))) issues.push('outside-room');
  const lowest = (q: P2) =>
    room.ceiling.planes.reduce(
      (bi, p, i, ps) => (planeAt(p, q) < planeAt(ps[bi] as Plane, q) - 1e-6 ? i : bi),
      0,
    );
  const first = lowest(sky.center);
  if (corners.some((q) => lowest(q) !== first)) issues.push('crosses-ridge');
  return issues;
}

// ------------------------------------------------------------------------------------ stairs

export interface StepBox {
  /** Box centre in world plan coordinates; y is measured up from this floor. */
  center: { x: number; y: number; z: number };
  size: { x: number; y: number; z: number };
  rotationY: number;
}

export interface StairGeometry {
  steps: StepBox[];
  /** Landing platforms (L and U stairs). */
  landings: StepBox[];
  /** Plan footprint (convex outline), used for the stairwell in the floor above. */
  footprint: P2[];
  riser: number;
  tread: number;
  /** 2·riser + tread, the comfort rule of thumb (Blondel): 0.60–0.65 m is comfortable. */
  blondel: number;
}

export type StairIssue = 'riser-too-high' | 'tread-too-short' | 'uncomfortable' | 'too-narrow';

/** Turns local stair coordinates (u forward, v to the right, metres) into world plan coordinates. */
function frame(stair: Pick<Stair, 'origin' | 'rotation'>) {
  const c = Math.cos(stair.rotation);
  const s = Math.sin(stair.rotation);
  return (u: number, v: number): P2 => ({
    x: stair.origin.x + u * c - v * s,
    z: stair.origin.z + u * s + v * c,
  });
}

function hull(points: P2[]): P2[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.z - b.z);
  const crossZ = (o: P2, a: P2, b: P2) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const lower: P2[] = [];
  for (const p of pts) {
    while (
      lower.length >= 2 &&
      crossZ(lower[lower.length - 2] as P2, lower[lower.length - 1] as P2, p) <= 0
    )
      lower.pop();
    lower.push(p);
  }
  const upper: P2[] = [];
  for (const p of [...pts].reverse()) {
    while (
      upper.length >= 2 &&
      crossZ(upper[upper.length - 2] as P2, upper[upper.length - 1] as P2, p) <= 0
    )
      upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)].map((p) => ({ x: mm(p.x), z: mm(p.z) }));
}

/**
 * Generates the steps of a stair rising `rise` metres (the floor-to-floor height). Local frame:
 * the stair starts at `origin` (centre of the first step's front edge) and climbs along
 * `rotation`; `turn` says which way L, U and spiral stairs turn.
 */
export function stairGeometry(stair: Stair, rise: number): StairGeometry {
  const n = stair.steps;
  const riser = rise / n;
  const w = stair.width;
  const side = stair.turn === 'right' ? 1 : -1;
  const at = frame(stair);
  const steps: StepBox[] = [];
  const landings: StepBox[] = [];
  const corners: P2[] = [];
  const box = (
    u: number,
    v: number,
    du: number,
    dv: number,
    top: number,
    rot: number,
    track = true, // spiral wedges are rotated: their footprint is the circle, added separately
  ) => {
    const c = at(u, v);
    if (track)
      corners.push(
        at(u - du / 2, v - dv / 2),
        at(u + du / 2, v - dv / 2),
        at(u + du / 2, v + dv / 2),
        at(u - du / 2, v + dv / 2),
      );
    return {
      center: { x: mm(c.x), y: mm(top / 2), z: mm(c.z) },
      size: { x: mm(du), y: mm(top), z: mm(dv) },
      rotationY: rot,
    };
  };
  // Solid steps from the floor up to each tread (simple, robust in 3D and in exports).
  const rot = -stair.rotation;
  let tread: number;
  if (stair.kind === 'straight') {
    tread = stair.run / n;
    for (let i = 0; i < n; i++)
      steps.push(box((i + 0.5) * tread, 0, tread, w, (i + 1) * riser, rot));
  } else if (stair.kind === 'l' || stair.kind === 'u') {
    const n1 = Math.ceil((n - 1) / 2); // two flights; the landing takes one riser
    const n2 = n - 1 - n1;
    tread = stair.run / n1;
    for (let i = 0; i < n1; i++)
      steps.push(box((i + 0.5) * tread, 0, tread, w, (i + 1) * riser, rot));
    const landTop = (n1 + 1) * riser;
    if (stair.kind === 'l') {
      landings.push(box(stair.run + w / 2, 0, w, w, landTop, rot));
      // Second flight goes sideways from the landing.
      for (let i = 0; i < n2; i++) {
        steps.push(
          box(
            stair.run + w / 2,
            side * (w / 2 + (i + 0.5) * tread),
            w,
            tread,
            landTop + (i + 1) * riser,
            rot,
          ),
        );
      }
    } else {
      landings.push(box(stair.run + w / 2, (side * w) / 2, w, 2 * w, landTop, rot));
      // Second flight comes back alongside the first.
      for (let i = 0; i < n2; i++) {
        steps.push(
          box(stair.run - (i + 0.5) * tread, side * w, tread, w, landTop + (i + 1) * riser, rot),
        );
      }
    }
  } else {
    // Spiral: steps are wedges around a central column, turning 360° over the whole flight.
    const outer = stair.run / 2;
    const sweep = (2 * Math.PI) / n;
    tread = outer * 0.66 * sweep; // walking line at two thirds of the radius
    for (let i = 0; i < n; i++) {
      const a = side * (i + 0.5) * sweep;
      const r = outer / 2;
      const u = r * Math.cos(a);
      const v = r * Math.sin(a);
      steps.push(box(u, v, outer, Math.max(0.05, outer * sweep), (i + 1) * riser, rot - a, false));
    }
    for (let k = 0; k < 16; k++)
      corners.push(at(outer * Math.cos((k * Math.PI) / 8), outer * Math.sin((k * Math.PI) / 8)));
  }
  return {
    steps,
    landings,
    footprint: hull(corners),
    riser: mm(riser),
    tread: mm(tread),
    blondel: mm(2 * riser + tread),
  };
}

/** Comfort and safety warnings (common guidance; local building rules may differ). */
export function stairIssues(g: StairGeometry, width: number): StairIssue[] {
  const issues: StairIssue[] = [];
  if (g.riser > 0.2) issues.push('riser-too-high');
  if (g.tread < 0.22) issues.push('tread-too-short');
  if (g.blondel < 0.58 || g.blondel > 0.66) issues.push('uncomfortable');
  if (width < 0.6) issues.push('too-narrow');
  return issues;
}

/** Number of steps giving the most comfortable risers for a floor-to-floor height (≈ 17.5 cm). */
export function suggestedSteps(rise: number): number {
  return Math.max(2, Math.round(rise / 0.175));
}

/**
 * Where to put a new stair on a floor: centred in a room (largest first) and turned so that its
 * whole footprint stays inside that room. Falls back to the largest room's centre.
 */
export function placeStair(
  rooms: readonly { outline: readonly P2[] }[],
  spec: Omit<Stair, 'id' | 'origin' | 'rotation'>,
  rise: number,
): Pick<Stair, 'origin' | 'rotation'> {
  const sorted = [...rooms].sort((a, b) => polygonArea(b.outline) - polygonArea(a.outline));
  const rotations = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  for (const room of sorted) {
    const c = centroid(room.outline);
    for (const rotation of rotations) {
      const fp = stairGeometry(
        { ...spec, id: '_', origin: { x: 0, z: 0 }, rotation },
        rise,
      ).footprint;
      const xs = fp.map((p) => p.x);
      const zs = fp.map((p) => p.z);
      const mid = {
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        z: (Math.min(...zs) + Math.max(...zs)) / 2,
      };
      const origin = { x: mm(c.x - mid.x), z: mm(c.z - mid.z) };
      const inside = fp.every((p, i) => {
        const q = fp[(i + 1) % fp.length] as P2;
        const at = (t: number) => ({
          x: origin.x + p.x + (q.x - p.x) * t,
          z: origin.z + p.z + (q.z - p.z) * t,
        });
        return [0, 0.25, 0.5, 0.75].every((t) => pointInPolygon(at(t), room.outline));
      });
      if (inside) return { origin, rotation };
    }
  }
  const first = sorted[0];
  return { origin: first ? centroid(first.outline) : { x: 0, z: 0 }, rotation: 0 };
}
