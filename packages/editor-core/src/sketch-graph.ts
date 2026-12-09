import { cross, distance, dot, length, signedArea, sub, type P2 } from './geometry';

/**
 * From rough strokes to closed rooms (M8, ADR 0020). Pure geometry on drawing units (pixels of a
 * photo or of the in-app canvas, y down = plan z, so the top of the drawing is north).
 *
 * 1. straighten: the dominant direction of the strokes becomes the x axis;
 * 2. strokes within `angleTol` of an axis become exactly horizontal or vertical;
 * 3. strokes on the same line are merged; small breaks close silently, breaks up to `gapMax`
 *    are bridged and remembered as door or passage candidates;
 * 4. strokes that stop short of, or run past, another one meet it at the intersection;
 * 5. a planar graph is built and its bounded faces are the rooms.
 */

export interface Seg {
  a: P2;
  b: P2;
}

export interface GraphOptions {
  /** Distance under which two strokes are the same line or two ends the same corner. */
  tol: number;
  /** Longest break in a line bridged as an opening candidate. */
  gapMax: number;
  /** Breaks up to this long are a pen lifting, not a door: merged silently (default `tol`). */
  mergeGap?: number;
  /** A stroke ending in the air is run on this far to meet a wall ahead (default `2 tol`). */
  extendMax?: number;
  /** Smallest room kept. */
  minArea: number;
  /** Strokes within this angle of an axis are snapped to it (radians). */
  angleTol?: number;
}

export interface Gap {
  at: P2;
  width: number;
}

export interface Frame {
  /** Rotation applied to straighten the drawing (radians), around `center`. */
  rotation: number;
  center: P2;
}

export interface SketchGraph {
  frame: Frame;
  nodes: P2[];
  edges: [number, number][];
  /** Bounded faces, counter-clockwise in (x, z), collinear corners removed. */
  faces: P2[][];
  /** Edges that enclose nothing but are long enough to be a wall of their own. */
  loose: Seg[];
  gaps: Gap[];
}

const DEG = Math.PI / 180;

export function rotate(p: P2, angle: number, c: P2): P2 {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = p.x - c.x;
  const dz = p.z - c.z;
  return { x: c.x + dx * cos - dz * sin, z: c.z + dx * sin + dz * cos };
}

/** Drawing → straightened frame. */
export const toFrame = (p: P2, f: Frame): P2 => rotate(p, -f.rotation, f.center);
/** Straightened frame → drawing (to draw the proposal over the picture). */
export const fromFrame = (p: P2, f: Frame): P2 => rotate(p, f.rotation, f.center);

/** Dominant direction modulo 90°, in (-45°, 45°]; long strokes weigh most (length²). */
export function dominantAngle(segs: readonly Seg[]): number {
  let c = 0;
  let s = 0;
  for (const g of segs) {
    const d = sub(g.b, g.a);
    const len = length(d);
    const a = Math.atan2(d.z, d.x) * 4;
    c += len * len * Math.cos(a);
    s += len * len * Math.sin(a);
  }
  return c === 0 && s === 0 ? 0 : Math.atan2(s, c) / 4;
}

type Oriented = Seg & { dir: 'h' | 'v' | 'd' };

function axisSnap(segs: readonly Seg[], angleTol: number): Oriented[] {
  return segs.map((g) => {
    const d = sub(g.b, g.a);
    let a = Math.abs(Math.atan2(d.z, d.x)); // 0..π
    if (a > Math.PI / 2) a = Math.PI - a; // 0..π/2
    if (a <= angleTol) {
      const z = (g.a.z + g.b.z) / 2;
      const [x0, x1] = g.a.x <= g.b.x ? [g.a.x, g.b.x] : [g.b.x, g.a.x];
      return { a: { x: x0, z }, b: { x: x1, z }, dir: 'h' };
    }
    if (a >= Math.PI / 2 - angleTol) {
      const x = (g.a.x + g.b.x) / 2;
      const [z0, z1] = g.a.z <= g.b.z ? [g.a.z, g.b.z] : [g.b.z, g.a.z];
      return { a: { x, z: z0 }, b: { x, z: z1 }, dir: 'v' };
    }
    return { ...g, dir: 'd' };
  });
}

/** Merges axis strokes lying on the same line; bridges and records breaks up to `gapMax`. */
function mergeLines(
  segs: readonly Oriented[],
  tol: number,
  mergeGap: number,
  gapMax: number,
  gaps: Gap[],
): Seg[] {
  const out: Seg[] = segs.filter((s) => s.dir === 'd');
  for (const dir of ['h', 'v'] as const) {
    // Work in (u along the line, w across it).
    const items = segs
      .filter((s) => s.dir === dir)
      .map((s) =>
        dir === 'h'
          ? { u0: s.a.x, u1: s.b.x, w: s.a.z, len: s.b.x - s.a.x }
          : { u0: s.a.z, u1: s.b.z, w: s.a.x, len: s.b.z - s.a.z },
      )
      .sort((p, q) => p.w - q.w);
    const clusters: (typeof items)[] = [];
    for (const it of items) {
      const last = clusters[clusters.length - 1];
      if (last) {
        const wsum = last.reduce((s, x) => s + x.len, 0) || 1;
        const mean = last.reduce((s, x) => s + x.w * x.len, 0) / wsum;
        if (Math.abs(it.w - mean) <= tol) {
          last.push(it);
          continue;
        }
      }
      clusters.push([it]);
    }
    for (const cl of clusters) {
      const wsum = cl.reduce((s, x) => s + Math.max(x.len, 1e-6), 0);
      const w = cl.reduce((s, x) => s + x.w * Math.max(x.len, 1e-6), 0) / wsum;
      const spans = cl.map((x) => [x.u0, x.u1] as [number, number]).sort((p, q) => p[0] - q[0]);
      let [s0, s1] = spans[0] as [number, number];
      const flush = () => {
        out.push(
          dir === 'h'
            ? { a: { x: s0, z: w }, b: { x: s1, z: w } }
            : { a: { x: w, z: s0 }, b: { x: w, z: s1 } },
        );
      };
      for (const [u0, u1] of spans.slice(1)) {
        const gap = u0 - s1;
        if (gap <= mergeGap) {
          s1 = Math.max(s1, u1);
        } else if (gap <= gapMax) {
          const mid = (s1 + u0) / 2;
          gaps.push({ at: dir === 'h' ? { x: mid, z: w } : { x: w, z: mid }, width: gap });
          s1 = Math.max(s1, u1);
        } else {
          flush();
          [s0, s1] = [u0, u1];
        }
      }
      flush();
    }
  }
  return out;
}

/** Intersection of the two infinite lines, or undefined when (nearly) parallel. */
function lineIntersection(p: Seg, q: Seg): P2 | undefined {
  const r = sub(p.b, p.a);
  const s = sub(q.b, q.a);
  const den = cross(r, s);
  if (Math.abs(den) < 1e-9 * length(r) * length(s) || Math.abs(den) < 1e-12) return undefined;
  const t = cross(sub(q.a, p.a), s) / den;
  return { x: p.a.x + r.x * t, z: p.a.z + r.z * t };
}

/** Parameter of `p` along the segment (0 at a, 1 at b), unclamped. */
function paramOn(p: P2, g: Seg): number {
  const d = sub(g.b, g.a);
  const l2 = dot(d, d);
  return l2 === 0 ? 0 : dot(sub(p, g.a), d) / l2;
}

function distToSeg(p: P2, g: Seg): number {
  const t = Math.min(1, Math.max(0, paramOn(p, g)));
  return distance(p, { x: g.a.x + (g.b.x - g.a.x) * t, z: g.a.z + (g.b.z - g.a.z) * t });
}

/** Extends a segment so it reaches `p` (p is on its line). */
function extendTo(g: Seg, p: P2): Seg {
  const t = paramOn(p, g);
  if (t < 0) return { a: p, b: g.b };
  if (t > 1) return { a: g.a, b: p };
  return g;
}

/** Strokes stopping short of each other (or of a crossing line) are extended to meet. */
function joinEnds(segs: Seg[], reach: number): Seg[] {
  const out = segs.map((s) => ({ ...s }));
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const p = out[i] as Seg;
      const q = out[j] as Seg;
      const x = lineIntersection(p, q);
      if (!x) continue;
      if (distToSeg(x, p) <= reach && distToSeg(x, q) <= reach) {
        out[i] = extendTo(p, x);
        out[j] = extendTo(q, x);
      }
    }
  }
  return out;
}

/**
 * A wall end touching nothing is almost always a corner or a T left open: run it on along its
 * own direction to the first wall ahead (or meet a wall that also stops short, at an L).
 */
function extendDangling(
  segs: Seg[],
  tol: number,
  reach: { tee: number; corner: number; door: number },
  gaps: Gap[],
): Seg[] {
  const out = segs.map((s) => ({ ...s }));
  const free = (p: P2, self: number) => !out.some((q, k) => k !== self && distToSeg(p, q) <= tol);
  for (let i = 0; i < out.length; i++) {
    for (const end of ['a', 'b'] as const) {
      const g = out[i] as Seg;
      const p = g[end];
      if (!free(p, i)) continue;
      const other = end === 'a' ? g.b : g.a;
      const len = distance(p, other);
      if (len === 0) continue;
      const dir = { x: (p.x - other.x) / len, z: (p.z - other.z) / len };
      // Only a wall attached at its other end runs on far (a door at its end); a stroke loose
      // at both ends is a free-standing wall and only closes small slips.
      const loose = free(other, i);
      // Door swings and leftovers of writing: short pieces touching nothing stay where they are
      // (and are pruned with the other dangling bits).
      if (loose && len < tol * 4) continue;
      // A short piece hanging off a wall is a door swing's tangent, not a wall to run on.
      const far = loose || len < tol * 4 ? reach.corner : reach.tee;
      let best: { cost: number; x: P2; j: number; meet: boolean } | undefined;
      out.forEach((q, j) => {
        if (j === i) return;
        const x = lineIntersection(g, q);
        if (!x) return;
        const t = dot(sub(x, p), dir);
        if (t <= 0 || t > far) return;
        const off = distToSeg(x, q);
        if (off <= tol) {
          // Just past the end of the other wall: both meet at the corner.
          if (!best || t < best.cost) best = { cost: t, x, j, meet: off > 1e-9 };
        } else if (off <= reach.corner && t <= reach.corner) {
          // An L: the other wall must also end in the air, near the corner.
          const near = distance(q.a, x) < distance(q.b, x) ? q.a : q.b;
          if (free(near, j) && (!best || t + off < best.cost)) {
            best = { cost: t + off, x, j, meet: true };
          }
        }
      });
      if (!best) continue;
      // A long run-on is a door at the end of the wall, not a pen stopping short.
      const run = distance(p, best.x);
      if (distToSeg(best.x, out[best.j] as Seg) <= tol && run > reach.door) {
        gaps.push({ at: { x: (p.x + best.x.x) / 2, z: (p.z + best.x.z) / 2 }, width: run });
      }
      out[i] = { ...g, [end]: best.x };
      if (best.meet) out[best.j] = extendTo(out[best.j] as Seg, best.x);
    }
  }
  return out;
}

/** An end lying on another wall (a T) is moved onto it, so the two meet in the graph. */
function snapTees(segs: Seg[], tol: number): Seg[] {
  const out = segs.map((s) => ({ ...s }));
  for (let j = 0; j < out.length; j++) {
    for (const end of ['a', 'b'] as const) {
      const p = (out[j] as Seg)[end];
      for (let i = 0; i < out.length; i++) {
        if (i === j) continue;
        const q = out[i] as Seg;
        const t = paramOn(p, q);
        if (t <= 0 || t >= 1 || distToSeg(p, q) > tol) continue;
        const on = { x: q.a.x + (q.b.x - q.a.x) * t, z: q.a.z + (q.b.z - q.a.z) * t };
        out[j] = { ...(out[j] as Seg), [end]: on };
        break;
      }
    }
  }
  return out;
}

function properIntersection(p: Seg, q: Seg, eps: number): P2 | undefined {
  const x = lineIntersection(p, q);
  if (!x) return undefined;
  return distToSeg(x, p) <= eps && distToSeg(x, q) <= eps ? x : undefined;
}

/** Splits at every crossing, merges near corners, returns a simple graph. */
function planarGraph(
  segs: readonly Seg[],
  tol: number,
): { nodes: P2[]; edges: [number, number][] } {
  const cuts: P2[][] = segs.map((s) => [s.a, s.b]);
  const eps = Math.max(tol * 0.05, 1e-6);
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const x = properIntersection(segs[i] as Seg, segs[j] as Seg, eps);
      if (x) {
        cuts[i]?.push(x);
        cuts[j]?.push(x);
      }
    }
  }
  const nodes: P2[] = [];
  const nodeOf = (p: P2): number => {
    const merge = tol * 0.5;
    const k = nodes.findIndex((n) => distance(n, p) <= merge);
    if (k >= 0) return k;
    nodes.push(p);
    return nodes.length - 1;
  };
  const keys = new Set<string>();
  const edges: [number, number][] = [];
  segs.forEach((s, i) => {
    const pts = (cuts[i] ?? []).slice().sort((p, q) => paramOn(p, s) - paramOn(q, s));
    for (let k = 0; k + 1 < pts.length; k++) {
      const u = nodeOf(pts[k] as P2);
      const v = nodeOf(pts[k + 1] as P2);
      if (u === v) continue;
      const key = u < v ? `${String(u)}-${String(v)}` : `${String(v)}-${String(u)}`;
      if (keys.has(key)) continue;
      keys.add(key);
      edges.push([u, v]);
    }
  });
  return { nodes, edges };
}

function degrees(n: number, edges: readonly [number, number][]): number[] {
  const deg = new Array<number>(n).fill(0);
  for (const [u, v] of edges) {
    deg[u] = (deg[u] ?? 0) + 1;
    deg[v] = (deg[v] ?? 0) + 1;
  }
  return deg;
}

/** Removes dangling edges until every node closes a loop; returns the long ones removed. */
function pruneDangling(
  nodes: readonly P2[],
  edges: [number, number][],
  keepLen: number,
): { core: [number, number][]; loose: Seg[] } {
  let core = edges.slice();
  const loose: Seg[] = [];
  for (;;) {
    const deg = degrees(nodes.length, core);
    const dangling = core.filter(([u, v]) => deg[u] === 1 || deg[v] === 1);
    if (!dangling.length) break;
    for (const [u, v] of dangling) {
      const a = nodes[u] as P2;
      const b = nodes[v] as P2;
      if (distance(a, b) >= keepLen) loose.push({ a, b });
    }
    const drop = new Set(dangling);
    core = core.filter((e) => !drop.has(e));
  }
  return { core, loose };
}

/** Removes corners where the outline goes straight on. */
export function dropCollinear(poly: readonly P2[], eps = 1e-6): P2[] {
  let pts = poly.slice();
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length] as P2;
      const b = pts[i] as P2;
      const c = pts[(i + 1) % pts.length] as P2;
      const ab = sub(b, a);
      const bc = sub(c, b);
      if (Math.abs(cross(ab, bc)) <= eps * length(ab) * length(bc) + 1e-12 && dot(ab, bc) > 0) {
        pts = pts.filter((_, k) => k !== i);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

/** Bounded faces of a planar graph (each edge seen from both sides). */
function faces(nodes: readonly P2[], edges: readonly [number, number][]): P2[][] {
  const around = nodes.map(() => [] as number[]);
  for (const [u, v] of edges) {
    around[u]?.push(v);
    around[v]?.push(u);
  }
  around.forEach((list, u) => {
    const o = nodes[u] as P2;
    list.sort((p, q) => {
      const a = nodes[p] as P2;
      const b = nodes[q] as P2;
      return Math.atan2(a.z - o.z, a.x - o.x) - Math.atan2(b.z - o.z, b.x - o.x);
    });
  });
  const seen = new Set<string>();
  const result: P2[][] = [];
  for (const [u0, v0] of edges) {
    for (const [s, t] of [
      [u0, v0],
      [v0, u0],
    ] as const) {
      if (seen.has(`${String(s)}>${String(t)}`)) continue;
      const loop: number[] = [];
      let u = s;
      let v = t;
      for (let guard = 0; guard <= edges.length * 2 + 2; guard++) {
        const key = `${String(u)}>${String(v)}`;
        if (seen.has(key)) break;
        seen.add(key);
        loop.push(u);
        const list = around[v] ?? [];
        const i = list.indexOf(u);
        const w = list[(i - 1 + list.length) % list.length] as number;
        u = v;
        v = w;
      }
      if (loop.length >= 3) result.push(loop.map((k) => nodes[k] as P2));
    }
  }
  // With the angular order above, bounded faces come out with positive signed area in (x, z) and
  // the outer face of each component negative (checked by the tests).
  return result.filter((f) => signedArea(f) > 0);
}

export function buildGraph(segments: readonly Seg[], opts: GraphOptions): SketchGraph {
  const angleTol = opts.angleTol ?? 12 * DEG;
  const usable = segments.filter((s) => distance(s.a, s.b) > opts.tol * 0.5);
  const pts = usable.flatMap((s) => [s.a, s.b]);
  const center = pts.length
    ? {
        x: (Math.min(...pts.map((p) => p.x)) + Math.max(...pts.map((p) => p.x))) / 2,
        z: (Math.min(...pts.map((p) => p.z)) + Math.max(...pts.map((p) => p.z))) / 2,
      }
    : { x: 0, z: 0 };
  // Scribbles and text strokes do not decide which way is straight.
  const long = usable.filter((g) => distance(g.a, g.b) >= opts.tol * 4);
  const frame: Frame = { rotation: dominantAngle(long.length ? long : usable), center };
  const straight = usable.map((s) => ({ a: toFrame(s.a, frame), b: toFrame(s.b, frame) }));
  const gaps: Gap[] = [];
  const merged = mergeLines(
    axisSnap(straight, angleTol),
    opts.tol,
    Math.max(opts.tol, opts.mergeGap ?? opts.tol),
    opts.gapMax,
    gaps,
  );
  const reach = Math.max(opts.tol * 2, opts.extendMax ?? 0);
  const joined = snapTees(
    extendDangling(
      joinEnds(merged, opts.tol * 2),
      opts.tol,
      {
        tee: Math.max(reach, opts.gapMax),
        corner: reach,
        door: Math.max(opts.tol, opts.mergeGap ?? opts.tol),
      },
      gaps,
    ),
    opts.tol,
  );
  const { nodes, edges } = planarGraph(joined, opts.tol);
  const { core, loose } = pruneDangling(nodes, edges, opts.tol * 4);
  const rooms = faces(nodes, core)
    .map((f) => dropCollinear(f))
    .filter((f) => f.length >= 3 && Math.abs(signedArea(f)) >= opts.minArea);
  return { frame, nodes, edges: core, faces: rooms, loose, gaps };
}

/** Douglas–Peucker simplification of one freehand stroke. */
export function simplifyStroke(points: readonly P2[], tol: number): P2[] {
  if (points.length <= 2) return points.slice();
  const a = points[0] as P2;
  const b = points[points.length - 1] as P2;
  let worst = -1;
  let far = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = distToSeg(points[i] as P2, { a, b });
    if (d > far) {
      far = d;
      worst = i;
    }
  }
  if (far <= tol || worst < 0) return [a, b];
  const left = simplifyStroke(points.slice(0, worst + 1), tol);
  const right = simplifyStroke(points.slice(worst), tol);
  return [...left.slice(0, -1), ...right];
}

/** Freehand strokes (in-app canvas) → straight pieces. */
export function strokesToSegments(strokes: readonly (readonly P2[])[], tol: number): Seg[] {
  return strokes.flatMap((stroke) => {
    const pts = simplifyStroke(stroke, tol);
    const out: Seg[] = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i] as P2;
      const b = pts[i + 1] as P2;
      if (distance(a, b) >= tol) out.push({ a, b });
    }
    return out;
  });
}
