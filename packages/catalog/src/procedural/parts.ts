/**
 * Shared building blocks of the parametric generators: a part collector, cabinet doors and
 * drawers with handles, legs, and open basins (sinks, tubs, shower trays) with a hollow inside.
 */
import type { Part } from './gltf.ts';
import { block, cylinder, emptyMesh, prism, transform, type Mesh, type Vec3 } from './kit.ts';
import { FINISHES, type Finish, type FinishName, type MaterialName } from './materials.ts';

export class Model {
  readonly parts: Part[] = [];
  add(material: MaterialName, mesh: Mesh): this {
    this.parts.push({ material, mesh });
    return this;
  }
}

export const finish = (name: FinishName): Finish => FINISHES[name];

/** Reverses a mesh's faces (inside surfaces of basins). */
export function flip(mesh: Mesh): Mesh {
  const out = emptyMesh();
  out.positions = [...mesh.positions];
  out.normals = mesh.normals.map((v) => -v);
  for (let i = 0; i < mesh.indices.length; i += 3) {
    out.indices.push(mesh.indices[i] ?? 0, mesh.indices[i + 2] ?? 0, mesh.indices[i + 1] ?? 0);
  }
  return out;
}

export type Outline = [number, number][];

/** Rectangle of w × d centred on (cx, cz) with corners rounded by r (convex outline). */
export function roundedRect(w: number, d: number, r: number, cx = 0, cz = 0, seg = 5): Outline {
  const rr = Math.max(0, Math.min(r, w / 2 - 1e-4, d / 2 - 1e-4));
  if (rr === 0) {
    return [
      [cx - w / 2, cz - d / 2],
      [cx + w / 2, cz - d / 2],
      [cx + w / 2, cz + d / 2],
      [cx - w / 2, cz + d / 2],
    ];
  }
  const out: Outline = [];
  const corners: [number, number, number][] = [
    [cx + w / 2 - rr, cz - d / 2 + rr, -Math.PI / 2],
    [cx + w / 2 - rr, cz + d / 2 - rr, 0],
    [cx - w / 2 + rr, cz + d / 2 - rr, Math.PI / 2],
    [cx - w / 2 + rr, cz - d / 2 + rr, Math.PI],
  ];
  for (const [x, z, a0] of corners) {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2);
      out.push([x + rr * Math.cos(a), z + rr * Math.sin(a)]);
    }
  }
  return out;
}

/** Ellipse of radii rx, rz centred on (cx, cz). */
export function ellipse(rx: number, rz: number, cx = 0, cz = 0, seg = 32): Outline {
  return Array.from({ length: seg }, (_, i) => {
    const a = (i / seg) * Math.PI * 2;
    return [cx + rx * Math.cos(a), cz + rz * Math.sin(a)] as [number, number];
  });
}

/** Side walls of an outline from y0 to y1, facing away from its centre (no caps). */
function sideWalls(outline: Outline, y0: number, y1: number): Mesh {
  const full = prism(outline, y0, y1);
  // prism() emits top cap, bottom cap, then the sides: drop the two caps.
  const capVerts = outline.length * 2;
  const capIdx = (outline.length - 2) * 3 * 2;
  return {
    positions: full.positions.slice(capVerts * 3),
    normals: full.normals.slice(capVerts * 3),
    indices: full.indices.slice(capIdx).map((i) => i - capVerts),
  };
}

/** Flat ring between two outlines with the same number of points, at height y, facing up. */
function topRing(outer: Outline, inner: Outline, y: number): Mesh {
  if (outer.length !== inner.length) throw new Error('topRing: outlines differ in length');
  const mesh = emptyMesh();
  const n = outer.length;
  for (const [x, z] of [...outer, ...inner]) {
    mesh.positions.push(x, y, z);
    mesh.normals.push(0, 1, 0);
  }
  // Orientation: counter-clockwise seen from above means (x, z) turning negatively in our
  // right-handed axes; pick the winding whose normal points up.
  const area = outer.reduce((s, p, i) => {
    const q = outer[(i + 1) % n] as [number, number];
    return s + (p[0] * q[1] - q[0] * p[1]);
  }, 0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const quad: [number, number, number, number] =
      area > 0 ? [n + i, n + j, j, i] : [i, j, n + j, n + i];
    const [a, b, c, d] = quad;
    mesh.indices.push(a, b, c, a, c, d);
  }
  return mesh;
}

/**
 * An open basin: outer walls, a flat rim, inside walls and an inside floor. `inner` must have the
 * same number of points as `outer` and lie inside it. Used for sinks, tubs and shower trays.
 */
export function basin(
  outer: Outline,
  inner: Outline,
  y0: number,
  floorY: number,
  top: number,
): Mesh[] {
  const floor = prism(inner, y0, floorY);
  return [
    sideWalls(outer, y0, top),
    topRing(outer, inner, top),
    flip(sideWalls(inner, floorY, top)),
    // Only the inside floor's top face is visible; the whole prism keeps the mesh closed below.
    floor,
    prism(outer, y0, y0 + 1e-3),
  ];
}

/** A closed slab with a rounded outline (seats, tops, trays). */
export const slab = (outline: Outline, y0: number, y1: number): Mesh => prism(outline, y0, y1);

export type HandleSide = 'left' | 'right' | 'top' | 'bottom' | 'none';

/** Handle depth in front of a door's face (bar plus posts). */
export const HANDLE_DEPTH = 0.028;

/** Bar handle: a short bar on two posts, vertical or horizontal, in front of `zFace`. */
export function handle(
  m: Model,
  material: MaterialName,
  x: number,
  y: number,
  zFace: number,
  vertical: boolean,
  length = 0.16,
): void {
  const r = 0.006;
  const zBar = zFace + HANDLE_DEPTH - r;
  if (vertical) {
    m.add(material, cylinder('y', [x, 0, zBar], r, y - length / 2, y + length / 2, 10));
    for (const dy of [-length / 2 + 0.015, length / 2 - 0.015])
      m.add(material, cylinder('z', [x, y + dy, 0], 0.004, zFace, zBar, 8));
  } else {
    m.add(material, cylinder('x', [0, y, zBar], r, x - length / 2, x + length / 2, 10));
    for (const dx of [-length / 2 + 0.015, length / 2 - 0.015])
      m.add(material, cylinder('z', [x + dx, y, 0], 0.004, zFace, zBar, 8));
  }
}

export interface FrontSpec {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** z of the front face. */
  z: number;
  handle: HandleSide;
  /** Material of the panel (defaults to the finish front). */
  material?: MaterialName;
  thickness?: number;
}

/**
 * A door or drawer front with a 3 mm reveal on every side, framed (classic) or flat, and its
 * handle placed near the given side.
 */
export function front(m: Model, f: Finish, s: FrontSpec): void {
  const gap = 0.0015;
  const t = s.thickness ?? 0.018;
  const x0 = s.x0 + gap;
  const x1 = s.x1 - gap;
  const y0 = s.y0 + gap;
  const y1 = s.y1 - gap;
  const mat = s.material ?? f.front;
  const w = x1 - x0;
  const h = y1 - y0;
  const cx = (x0 + x1) / 2;
  if (w <= 0 || h <= 0) throw new Error('front: empty panel');
  if (f.framed && w > 0.2 && h > 0.12) {
    // Recessed centre panel inside a raised frame.
    const fw = Math.min(0.06, w / 5, h / 5);
    m.add(mat, block(cx, y0, s.z - t / 2, w, h, t * 0.6, 0.001));
    m.add(mat, block(x0 + fw / 2, y0, s.z - t / 2, fw, h, t, 0.002));
    m.add(mat, block(x1 - fw / 2, y0, s.z - t / 2, fw, h, t, 0.002));
    m.add(mat, block(cx, y0, s.z - t / 2, w - 2 * fw, fw, t, 0.002));
    m.add(mat, block(cx, y1 - fw, s.z - t / 2, w - 2 * fw, fw, t, 0.002));
  } else {
    m.add(mat, block(cx, y0, s.z - t / 2, w, h, t, 0.002));
  }
  const inset = 0.05;
  const len = Math.min(
    0.16,
    Math.max(0.08, (s.handle === 'top' || s.handle === 'bottom' ? w : h) * 0.4),
  );
  switch (s.handle) {
    case 'left':
      handle(m, f.handle, x0 + inset, Math.min(y1 - 0.12, (y0 + y1) / 2 + h * 0.3), s.z, true, len);
      break;
    case 'right':
      handle(m, f.handle, x1 - inset, Math.min(y1 - 0.12, (y0 + y1) / 2 + h * 0.3), s.z, true, len);
      break;
    case 'top':
      handle(m, f.handle, cx, y1 - Math.min(0.05, h / 3), s.z, false, len);
      break;
    case 'bottom':
      handle(m, f.handle, cx, y0 + Math.min(0.05, h / 3), s.z, false, len);
      break;
    case 'none':
      break;
  }
}

/**
 * Splits [x0, x1] into n equal doors. Handles go towards the middle ('inner'; a single door gets
 * its handle on the right), or all on the given side.
 */
export function doors(
  m: Model,
  f: Finish,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z: number,
  n: number,
  handles: 'inner' | HandleSide = 'inner',
): void {
  const w = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const inner: HandleSide = n === 1 ? 'right' : i < n / 2 ? 'right' : 'left';
    const side: HandleSide = handles === 'inner' ? inner : handles;
    front(m, f, { x0: x0 + i * w, x1: x0 + (i + 1) * w, y0, y1, z, handle: side });
  }
}

/** Stacked drawers from y0 to y1 with horizontal handles; heights as fractions (sum 1). */
export function drawers(
  m: Model,
  f: Finish,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z: number,
  fractions: readonly number[],
): void {
  let y = y1;
  for (const fr of fractions) {
    const h = (y1 - y0) * fr;
    front(m, f, { x0, x1, y0: y - h, y1: y, z, handle: 'top' });
    y -= h;
  }
}

/** Four straight legs under a top of w × d, inset from its corners. */
export function legs(
  m: Model,
  material: MaterialName,
  w: number,
  d: number,
  height: number,
  size = 0.04,
  inset = 0.03,
  round = false,
): void {
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const x = sx * (w / 2 - inset - size / 2);
      const z = sz * (d / 2 - inset - size / 2);
      m.add(
        material,
        round
          ? cylinder('y', [x, 0, z], size / 2, 0, height, 12)
          : block(x, 0, z, size, height, size),
      );
    }
}

/** Translates a mesh. */
export const at = (mesh: Mesh, t: Vec3): Mesh => transform(mesh, { translate: t });
