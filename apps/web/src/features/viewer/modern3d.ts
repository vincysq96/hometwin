import { isFrenchWindow, wallLength } from '@hometwin/editor-core';
import type { Floor, Opening, Wall } from '@hometwin/scene-schema';
import type { WallPrism } from './structure3d';

/**
 * Pure builders for the M7 "dollhouse" look (ADR 0018): walls cut at a height with a dark cap,
 * floor slabs and the plinth, window and door frames. They return plain numbers, so they are
 * unit-tested without WebGL.
 */

const EPS = 1e-6;
type Pt = [number, number];

/** Clips a wall piece outline (u, v) to the half-plane v ≤ h (Sutherland–Hodgman, one edge). */
export function clipBelow(outline: readonly Pt[], h: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i] ?? [0, 0];
    const b = outline[(i + 1) % outline.length] ?? [0, 0];
    const aIn = a[1] <= h + EPS;
    const bIn = b[1] <= h + EPS;
    if (aIn) out.push(a);
    if (aIn !== bIn) {
      const t = (h - a[1]) / (b[1] - a[1]);
      out.push([a[0] + t * (b[0] - a[0]), h]);
    }
  }
  // Drop consecutive duplicates (a vertex exactly on the cut line).
  return out.filter((p, i) => {
    const q = out[(i + out.length - 1) % out.length] ?? p;
    return out.length === 1 || Math.hypot(p[0] - q[0], p[1] - q[1]) > EPS;
  });
}

/** Wall prisms cut at `cut` metres above the floor; pieces entirely above the cut disappear. */
export function cutPrisms(prisms: readonly WallPrism[], cut: number | undefined): WallPrism[] {
  if (cut === undefined) return [...prisms];
  return prisms.flatMap((p) => {
    const outline = clipBelow(p.outline, cut);
    const vs = outline.map(([, v]) => v);
    if (outline.length < 3 || Math.max(...vs) - Math.min(...vs) < 1e-3) return [];
    return [{ key: p.key, outline }];
  });
}

/** A cap: a thin dark strip lying on a top edge of a wall piece, in the wall's local frame. */
export interface Cap {
  key: string;
  /** Centre (u, v) in the wall frame. */
  center: Pt;
  length: number;
  /** Rotation around the wall's local z axis (slope of the edge). */
  angle: number;
}

export const CAP_THICKNESS = 0.03;

/**
 * Caps on the top edges of a wall piece: the edges whose solid side is below them (walking the
 * outline counter-clockwise, those going from higher u to lower u). Vertical edges and the bottom
 * get none.
 */
export function wallCaps(prism: WallPrism): Cap[] {
  const pts = prism.outline;
  // Orientation: make the walk counter-clockwise in (u, v).
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i] ?? [0, 0];
    const b = pts[(i + 1) % pts.length] ?? [0, 0];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const ccw = area > 0;
  const caps: Cap[] = [];
  for (let i = 0; i < pts.length; i++) {
    let a = pts[i] ?? [0, 0];
    let b = pts[(i + 1) % pts.length] ?? [0, 0];
    if (!ccw) [a, b] = [b, a];
    const du = b[0] - a[0];
    const dv = b[1] - a[1];
    // Counter-clockwise: the solid is on the left. A top edge runs towards −u.
    if (du >= -EPS) continue;
    const length = Math.hypot(du, dv);
    if (length < 1e-3) continue;
    caps.push({
      key: `${prism.key}-cap${i}`,
      center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + CAP_THICKNESS / 2],
      length,
      angle: Math.atan2(-dv, -du) + 0, // + 0 turns -0 into 0
    });
  }
  return caps;
}

/** A box in world space (centre, size, yaw), as used for slabs and frames. */
export interface Box {
  key: string;
  position: [number, number, number];
  size: [number, number, number];
  rotationY: number;
}

/**
 * The slab under a floor: one prism per room (its outline extruded down) plus one box per wall
 * footprint, so the outer half of the exterior walls is supported too. Returned as wall boxes;
 * room slabs are built from the room outlines by the mesh.
 */
export function wallFootings(floor: Floor, thickness: number): Box[] {
  return floor.walls.map((w) => {
    const len = wallLength(w);
    const dx = w.end.x - w.start.x;
    const dz = w.end.z - w.start.z;
    return {
      key: `${w.id}-footing`,
      position: [
        (w.start.x + w.end.x) / 2,
        floor.elevation - thickness / 2,
        (w.start.z + w.end.z) / 2,
      ],
      // Extended by the thickness so the corners close.
      size: [len + w.thickness, thickness, w.thickness],
      rotationY: -Math.atan2(dz, dx),
    };
  });
}

/** Frame profile (face width × depth) and glass/leaf sizes, in metres. */
export const FRAME = { face: 0.06, depth: 0.08, leaf: 0.04, glass: 0.008, sill: 0.04 };

export interface OpeningParts {
  frame: Box[];
  glass: Box[];
  leaf: Box[];
  sill: Box[];
}

/**
 * Frames, glass, sills and door leaves of an opening, in the wall's local frame (u along the wall,
 * v up, z across). Passages get a frame only. `cut` hides what lies above the dollhouse cut.
 */
export function openingParts(wall: Wall, o: Opening, cut?: number): OpeningParts {
  const len = wallLength(wall);
  const from = Math.max(0, o.offset);
  const to = Math.min(len, o.offset + o.width);
  const bottom = Math.max(0, o.sillHeight);
  const top = Math.min(wall.height, o.sillHeight + o.height);
  const parts: OpeningParts = { frame: [], glass: [], leaf: [], sill: [] };
  if (to - from < 2 * FRAME.face || top - bottom < 2 * FRAME.face) return parts;
  const f = FRAME.face;
  const midU = (from + to) / 2;
  const w = to - from;
  const h = top - bottom;
  const box = (key: string, u: number, v: number, su: number, sv: number, sz: number): Box => ({
    key: `${o.id}-${key}`,
    position: [u, v, 0],
    size: [su, sv, sz],
    rotationY: 0,
  });
  parts.frame.push(
    box('l', from + f / 2, bottom + h / 2, f, h, FRAME.depth),
    box('r', to - f / 2, bottom + h / 2, f, h, FRAME.depth),
    box('t', midU, top - f / 2, w, f, FRAME.depth),
  );
  if (o.kind === 'window') {
    parts.frame.push(box('b', midU, bottom + f / 2, w, f, FRAME.depth));
    // A central mullion on windows wider than 1 m.
    if (w > 1)
      parts.frame.push(box('m', midU, bottom + h / 2, f * 0.8, h - 2 * f, FRAME.depth * 0.8));
    parts.glass.push(box('glass', midU, bottom + h / 2, w - 2 * f, h - 2 * f, FRAME.glass));
    if (isFrenchWindow(o)) {
      // French window (M9): a flush threshold instead of a sill below the floor, and a
      // horizontal rail at hand height across both leaves.
      parts.sill.push(box('threshold', midU, 0.005, w, 0.01, wall.thickness));
      parts.frame.push(box('rail', midU, bottom + 0.9, w - 2 * f, f * 0.8, FRAME.depth * 0.8));
    } else {
      const sillDepth = wall.thickness + 0.06;
      parts.sill.push(box('sill', midU, bottom - FRAME.sill / 2, w + 0.08, FRAME.sill, sillDepth));
    }
  } else if (o.kind === 'door') {
    // A closed leaf, flush with the frame.
    parts.leaf.push(box('leaf', midU, bottom + (h - f) / 2, w - 2 * f, h - f, FRAME.leaf));
  }
  if (cut === undefined) return parts;
  const clip = (boxes: Box[]) =>
    boxes.flatMap((b) => {
      const lo = b.position[1] - b.size[1] / 2;
      const hi = Math.min(b.position[1] + b.size[1] / 2, cut);
      if (hi - lo < 1e-3) return [];
      return [
        {
          ...b,
          position: [b.position[0], (lo + hi) / 2, 0] as Box['position'],
          size: [b.size[0], hi - lo, b.size[2]] as Box['size'],
        },
      ];
    });
  return {
    frame: clip(parts.frame),
    glass: clip(parts.glass),
    leaf: clip(parts.leaf),
    sill: clip(parts.sill),
  };
}

/** Render quality levels (ADR 0018). */
export type Quality = 'fast' | 'balanced' | 'high';

export interface QualitySettings {
  shadows: boolean;
  shadowMapSize: number;
  ambientOcclusion: boolean;
  dpr: [number, number];
}

export function qualitySettings(q: Quality): QualitySettings {
  switch (q) {
    case 'fast':
      return { shadows: false, shadowMapSize: 0, ambientOcclusion: false, dpr: [1, 1.5] };
    case 'balanced':
      return { shadows: true, shadowMapSize: 2048, ambientOcclusion: true, dpr: [1, 1.5] };
    case 'high':
      return { shadows: true, shadowMapSize: 4096, ambientOcclusion: true, dpr: [1, 2] };
  }
}

/**
 * Picks a starting quality from what the browser tells about the GPU: software renderers and
 * small screens get "fast", integrated GPUs "balanced", the rest "high". The user can override it.
 */
export function guessQuality(renderer: string | undefined, maxTextureSize: number): Quality {
  const r = (renderer ?? '').toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render/.test(r) || maxTextureSize < 8192) return 'fast';
  if (/intel|iris|uhd|adreno|mali|apple m1|powervr/.test(r)) return 'balanced';
  return 'high';
}
