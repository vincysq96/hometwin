import type { Floor } from '@hometwin/scene-schema';
import { mm, projectOnSegment, type P2 } from './geometry';
import { snapToGrid } from './snap';

/**
 * Snapping for the room and wall drawing tools (M10, M6 debt). A clicked point snaps, within
 * `threshold`, in this order: to an existing corner or wall end; to the horizontal or vertical
 * through the previous corner or the first corner (right angles); onto an existing wall; and
 * whatever is still free goes to the grid. Holding Alt places the point exactly where clicked.
 */

export type DraftSnapKind = 'corner' | 'axis' | 'wall' | 'grid' | 'free';

export interface DraftSnap {
  point: P2;
  kind: DraftSnapKind;
  /** Lines to draw as guides (reference → point), in plan coordinates. */
  guides: [P2, P2][];
}

export interface DraftContext {
  /** Existing corners: wall ends and room vertices on the floor. */
  corners: readonly P2[];
  walls: readonly { start: P2; end: P2 }[];
  /** Corners of the drawing so far (first to last). */
  draft: readonly P2[];
  gridStep: number;
  threshold?: number;
  /** Alt held: no snapping. */
  free?: boolean;
}

export const DRAFT_SNAP = 0.25;

/** Corners and walls of a floor, for `snapDraftPoint`. */
export function draftTargets(floor: Floor): Pick<DraftContext, 'corners' | 'walls'> {
  const corners: P2[] = [];
  const seen = new Set<string>();
  const push = (p: P2) => {
    const key = `${mm(p.x).toString()},${mm(p.z).toString()}`;
    if (!seen.has(key)) {
      seen.add(key);
      corners.push(p);
    }
  };
  for (const w of floor.walls) {
    push(w.start);
    push(w.end);
  }
  for (const r of floor.rooms) r.outline.forEach(push);
  return { corners, walls: floor.walls.map((w) => ({ start: w.start, end: w.end })) };
}

const dist = (a: P2, b: P2) => Math.hypot(a.x - b.x, a.z - b.z);

/** Where segment a-b crosses the line x = v (axis 'x') or z = v (axis 'z'), if it does. */
function crossAxis(a: P2, b: P2, axis: 'x' | 'z', v: number): P2 | undefined {
  const a0 = a[axis];
  const b0 = b[axis];
  if (Math.abs(b0 - a0) < 1e-9 || (v - a0) * (v - b0) > 1e-12) return undefined;
  const t = (v - a0) / (b0 - a0);
  return { x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) };
}

const round = (p: P2): P2 => ({ x: mm(p.x), z: mm(p.z) });

export function snapDraftPoint(p: P2, ctx: DraftContext): DraftSnap {
  if (ctx.free) return { point: round(p), kind: 'free', guides: [] };
  const thr = ctx.threshold ?? DRAFT_SNAP;
  const last = ctx.draft[ctx.draft.length - 1];
  const first = ctx.draft[0];

  // 1. Existing corners, and the drawing's own first corner (to close it).
  const targets = [...ctx.corners, ...(first && ctx.draft.length >= 3 ? [first] : [])];
  let best: P2 | undefined;
  for (const c of targets) {
    if (dist(c, p) <= thr && (!best || dist(c, p) < dist(best, p))) best = c;
  }
  if (best) return { point: round(best), kind: 'corner', guides: [] };

  // 2. Right angles: align with the previous corner, or with the first one.
  const refs = [last, ctx.draft.length >= 2 ? first : undefined].filter((r): r is P2 => !!r);
  let x: number | undefined;
  let z: number | undefined;
  const guides: [P2, P2][] = [];
  let xRef: P2 | undefined;
  let zRef: P2 | undefined;
  for (const r of refs) {
    if (x === undefined && Math.abs(p.x - r.x) <= thr) {
      x = r.x;
      xRef = r;
    }
    if (z === undefined && Math.abs(p.z - r.z) <= thr) {
      z = r.z;
      zRef = r;
    }
  }
  if (x !== undefined && z !== undefined) {
    const point = round({ x, z });
    if (xRef) guides.push([xRef, point]);
    if (zRef) guides.push([zRef, point]);
    return { point, kind: 'axis', guides };
  }

  // 3. Onto a wall: where the axis line crosses it, or the closest point of the wall.
  let onWall: P2 | undefined;
  for (const w of ctx.walls) {
    let q: P2 | undefined;
    if (x !== undefined) q = crossAxis(w.start, w.end, 'x', x);
    else if (z !== undefined) q = crossAxis(w.start, w.end, 'z', z);
    else q = projectOnSegment(p, w).point;
    if (q && dist(q, p) <= thr && (!onWall || dist(q, p) < dist(onWall, p))) onWall = q;
  }
  if (onWall) {
    const point = round(onWall);
    if (xRef) guides.push([xRef, point]);
    if (zRef) guides.push([zRef, point]);
    return { point, kind: 'wall', guides };
  }

  // 4. The grid for what is still free.
  const point = {
    x: x ?? snapToGrid(p.x, ctx.gridStep),
    z: z ?? snapToGrid(p.z, ctx.gridStep),
  };
  if (x !== undefined || z !== undefined) {
    const r = round(point);
    if (xRef) guides.push([xRef, r]);
    if (zRef) guides.push([zRef, r]);
    return { point: r, kind: 'axis', guides };
  }
  return { point: round(point), kind: 'grid', guides };
}
