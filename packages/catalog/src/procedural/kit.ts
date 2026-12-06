/**
 * A small modelling kit for the parametric catalogue (M9, ADR 0021): pure functions that build
 * triangle meshes in metres, glTF axes (x width, y up, z depth; the front of a piece faces +Z).
 * Flat-shaded solids (boxes, chamfered boxes, prisms) get one normal per face; round shapes
 * (cylinders, lathes) get smooth normals around their axis.
 */

export type Vec3 = [number, number, number];

export interface Mesh {
  /** xyz per vertex. */
  positions: number[];
  /** Unit normal per vertex. */
  normals: number[];
  /** Counter-clockwise triangles seen from outside. */
  indices: number[];
}

export const emptyMesh = (): Mesh => ({ positions: [], normals: [], indices: [] });

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Appends a planar convex polygon (vertices in order, either winding) facing `outward`. */
function polygon(mesh: Mesh, pts: readonly Vec3[], outward: Vec3): void {
  // Newell's method: robust plane normal of a planar polygon.
  let n: Vec3 = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i] as Vec3;
    const b = pts[(i + 1) % pts.length] as Vec3;
    n = [
      n[0] + (a[1] - b[1]) * (a[2] + b[2]),
      n[1] + (a[2] - b[2]) * (a[0] + b[0]),
      n[2] + (a[0] - b[0]) * (a[1] + b[1]),
    ];
  }
  const ordered = dot(n, outward) < 0 ? [...pts].reverse() : pts;
  const normal = norm(dot(n, outward) < 0 ? [-n[0], -n[1], -n[2]] : n);
  const base = mesh.positions.length / 3;
  for (const p of ordered) {
    mesh.positions.push(...p);
    mesh.normals.push(...normal);
  }
  for (let i = 1; i < ordered.length - 1; i++) mesh.indices.push(base, base + i, base + i + 1);
}

/** Sorts coplanar points around their centroid, seen along `axis`. */
function aroundAxis(pts: Vec3[], axis: Vec3): Vec3[] {
  const c: Vec3 = [0, 0, 0];
  for (const p of pts)
    for (let k = 0; k < 3; k++) c[k] = (c[k] as number) + (p[k] ?? 0) / pts.length;
  const u = norm(Math.abs(axis[0]) < 0.9 ? cross(axis, [1, 0, 0]) : cross(axis, [0, 1, 0]));
  const v = cross(axis, u);
  return [...pts].sort((a, b) => {
    const da = sub(a, c);
    const db = sub(b, c);
    return Math.atan2(dot(da, v), dot(da, u)) - Math.atan2(dot(db, v), dot(db, u));
  });
}

/**
 * Axis-aligned box between two corners, with its edges chamfered by `bevel` metres (0 = sharp).
 * The chamfer catches light on the edges, which is what makes simple furniture read as solid.
 */
export function box(min: Vec3, max: Vec3, bevel = 0): Mesh {
  const mesh = emptyMesh();
  const c: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const h: Vec3 = [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2];
  if (h.some((v) => !(v > 0))) throw new Error(`box: empty extent ${JSON.stringify(h)}`);
  const r = Math.max(0, Math.min(bevel, 0.45 * Math.min(...h)));
  const at = (p: Vec3): Vec3 => [c[0] + p[0], c[1] + p[1], c[2] + p[2]];
  const signs = [-1, 1] as const;
  // Point of corner s that lies on the face of axis a (full extent on a, pulled in on the others).
  const pt = (s: Vec3, a: number): Vec3 =>
    at([0, 1, 2].map((k) => (s[k] ?? 0) * (k === a ? (h[k] ?? 0) : (h[k] ?? 0) - r)) as Vec3);
  for (let a = 0; a < 3; a++) {
    for (const sa of signs) {
      const out: Vec3 = [0, 0, 0];
      out[a] = sa;
      const pts: Vec3[] = [];
      for (const s1 of signs)
        for (const s2 of signs) {
          const s: Vec3 = [0, 0, 0];
          s[a] = sa;
          s[(a + 1) % 3] = s1;
          s[(a + 2) % 3] = s2;
          pts.push(pt(s, a));
        }
      polygon(mesh, aroundAxis(pts, out), out);
    }
  }
  if (r === 0) return mesh;
  // Edge strips between two faces, and corner triangles.
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3;
    const e = (a + 2) % 3;
    for (const sa of signs)
      for (const sb of signs) {
        const out: Vec3 = [0, 0, 0];
        out[a] = sa;
        out[b] = sb;
        const pts: Vec3[] = [];
        for (const se of signs) {
          const s: Vec3 = [0, 0, 0];
          s[a] = sa;
          s[b] = sb;
          s[e] = se;
          pts.push(pt(s, a), pt(s, b));
        }
        polygon(mesh, aroundAxis(pts, norm(out)), norm(out));
      }
  }
  for (const sx of signs)
    for (const sy of signs)
      for (const sz of signs) {
        const s: Vec3 = [sx, sy, sz];
        polygon(mesh, [pt(s, 0), pt(s, 1), pt(s, 2)], norm(s));
      }
  return mesh;
}

/** Box from its bottom-centre point and size (the usual way furniture is described). */
export function block(
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  bevel = 0,
): Mesh {
  return box([x - sx / 2, y, z - sz / 2], [x + sx / 2, y + sy, z + sz / 2], bevel);
}

export type Axis = 'x' | 'y' | 'z';

/** Maps (radial u, radial v, along) to xyz for a given axis. */
const orient = (axis: Axis, u: number, v: number, w: number): Vec3 =>
  axis === 'y' ? [u, w, v] : axis === 'x' ? [w, u, v] : [u, v, w];

/**
 * Closed cylinder of `radius`, from `from` to `to` along `axis` through (cx, cy, cz) on the other
 * two axes; smooth sides, flat caps.
 */
export function cylinder(
  axis: Axis,
  centre: Vec3,
  radius: number,
  from: number,
  to: number,
  segments = 24,
): Mesh {
  return lathe(
    axis,
    centre,
    [
      [0, from],
      [radius, from],
      [radius, to],
      [0, to],
    ],
    segments,
  );
}

/**
 * Surface of revolution: `profile` is a list of (radius, along-axis) points; consecutive points
 * with the same radius-and-position form sharp creases (each segment gets its own normals).
 * `centre` gives the axis position on the other two coordinates (its along-axis value is ignored).
 */
export function lathe(
  axis: Axis,
  centre: Vec3,
  profile: readonly (readonly [number, number])[],
  segments = 24,
): Mesh {
  const mesh = emptyMesh();
  const off = (p: Vec3): Vec3 => {
    const q: Vec3 = [...p];
    const k = axis === 'x' ? [1, 2] : axis === 'y' ? [0, 2] : [0, 1];
    for (const i of k) q[i] = (q[i] ?? 0) + (centre[i] ?? 0);
    return q;
  };
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, w0] = profile[i] as readonly [number, number];
    const [r1, w1] = profile[i + 1] as readonly [number, number];
    if (r0 === 0 && r1 === 0) continue;
    // Profile tangent (dr, dw) → outward normal (dw, -dr) in the (radial, axis) plane, oriented
    // so that a profile walked bottom → top on the outside points away from the axis.
    const dr = r1 - r0;
    const dw = w1 - w0;
    const len = Math.hypot(dr, dw) || 1;
    const nr = dw / len;
    const nw = -dr / len;
    const base = mesh.positions.length / 3;
    for (let s = 0; s <= segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      const cu = Math.cos(a);
      const su = Math.sin(a);
      for (const [r, w] of [
        [r0, w0],
        [r1, w1],
      ] as const) {
        mesh.positions.push(...off(orient(axis, r * cu, r * su, w)));
        mesh.normals.push(...norm(orient(axis, nr * cu, nr * su, nw)));
      }
    }
    for (let s = 0; s < segments; s++) {
      const a = base + s * 2;
      // (a, a+1) on this meridian, (a+2, a+3) on the next.
      const tri = (p: number, q: number, r: number) => {
        // Orient each triangle so its geometric normal agrees with the stored one.
        const P = vertex(mesh, p);
        const n = cross(sub(vertex(mesh, q), P), sub(vertex(mesh, r), P));
        const stored: Vec3 = [
          mesh.normals[p * 3] ?? 0,
          mesh.normals[p * 3 + 1] ?? 0,
          mesh.normals[p * 3 + 2] ?? 0,
        ];
        if (dot(n, stored) >= 0) mesh.indices.push(p, q, r);
        else mesh.indices.push(p, r, q);
      };
      if (!(r0 === 0)) tri(a, a + 2, a + 1);
      if (!(r1 === 0)) tri(a + 1, a + 2, a + 3);
    }
  }
  return mesh;
}

const vertex = (m: Mesh, i: number): Vec3 => [
  m.positions[i * 3] ?? 0,
  m.positions[i * 3 + 1] ?? 0,
  m.positions[i * 3 + 2] ?? 0,
];

/**
 * Vertical prism: a convex outline in the XZ plane (any winding) extruded from y0 to y1, with
 * flat caps and one flat face per side.
 */
export function prism(
  outline: readonly (readonly [number, number])[],
  y0: number,
  y1: number,
): Mesh {
  if (outline.length < 3) throw new Error('prism: outline needs 3 points');
  if (!isConvex(outline)) throw new Error('prism: outline must be convex');
  const mesh = emptyMesh();
  const cx = outline.reduce((s, p) => s + p[0], 0) / outline.length;
  const cz = outline.reduce((s, p) => s + p[1], 0) / outline.length;
  polygon(
    mesh,
    outline.map(([x, z]) => [x, y1, z] as Vec3),
    [0, 1, 0],
  );
  polygon(
    mesh,
    outline.map(([x, z]) => [x, y0, z] as Vec3),
    [0, -1, 0],
  );
  for (let i = 0; i < outline.length; i++) {
    const [ax, az] = outline[i] as readonly [number, number];
    const [bx, bz] = outline[(i + 1) % outline.length] as readonly [number, number];
    const out: Vec3 = [(ax + bx) / 2 - cx, 0, (az + bz) / 2 - cz];
    polygon(
      mesh,
      [
        [ax, y0, az],
        [bx, y0, bz],
        [bx, y1, bz],
        [ax, y1, az],
      ],
      out,
    );
  }
  return mesh;
}

/** True if the outline turns the same way at every corner (collinear corners allowed). */
export function isConvex(outline: readonly (readonly [number, number])[]): boolean {
  let sign = 0;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i] as readonly [number, number];
    const b = outline[(i + 1) % outline.length] as readonly [number, number];
    const c = outline[(i + 2) % outline.length] as readonly [number, number];
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-12) continue;
    if (sign === 0) sign = Math.sign(z);
    else if (Math.sign(z) !== sign) return false;
  }
  return true;
}

/** Applies `scale` (per axis) then `rotateY` (radians) then `translate` to a copy of the mesh. */
export function transform(
  mesh: Mesh,
  t: { scale?: Vec3; rotateY?: number; rotateX?: number; translate?: Vec3 },
): Mesh {
  const s = t.scale ?? [1, 1, 1];
  const ry = t.rotateY ?? 0;
  const rx = t.rotateX ?? 0;
  const [cy, sy] = [Math.cos(ry), Math.sin(ry)];
  const [cx, sx] = [Math.cos(rx), Math.sin(rx)];
  const tr = t.translate ?? [0, 0, 0];
  const rot = (v: Vec3): Vec3 => {
    // X then Y rotation (three.js convention: +Y yaw turns +Z towards +X).
    const a: Vec3 = [v[0], v[1] * cx - v[2] * sx, v[1] * sx + v[2] * cx];
    return [a[0] * cy + a[2] * sy, a[1], -a[0] * sy + a[2] * cy];
  };
  const out = emptyMesh();
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const p = rot([
      (mesh.positions[i] ?? 0) * s[0],
      (mesh.positions[i + 1] ?? 0) * s[1],
      (mesh.positions[i + 2] ?? 0) * s[2],
    ]);
    out.positions.push(p[0] + tr[0], p[1] + tr[1], p[2] + tr[2]);
    // Normals transform with the inverse transpose: divide by the scale, then rotate.
    const n = rot(
      norm([
        (mesh.normals[i] ?? 0) / s[0],
        (mesh.normals[i + 1] ?? 0) / s[1],
        (mesh.normals[i + 2] ?? 0) / s[2],
      ]),
    );
    out.normals.push(...n);
  }
  // A mirror (odd number of negative scales) flips the winding.
  const mirrored = s.filter((v) => v < 0).length % 2 === 1;
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [mesh.indices[i] ?? 0, mesh.indices[i + 1] ?? 0, mesh.indices[i + 2] ?? 0];
    out.indices.push(...(mirrored ? [a, c, b] : [a, b, c]));
  }
  return out;
}

/** Concatenates meshes into one. */
export function merge(meshes: readonly Mesh[]): Mesh {
  const out = emptyMesh();
  for (const m of meshes) {
    const base = out.positions.length / 3;
    out.positions.push(...m.positions);
    out.normals.push(...m.normals);
    for (const i of m.indices) out.indices.push(base + i);
  }
  return out;
}

/** Axis-aligned bounds of a set of meshes. */
export function bounds(meshes: readonly Mesh[]): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const m of meshes)
    for (let i = 0; i < m.positions.length; i += 3)
      for (let k = 0; k < 3; k++) {
        const v = m.positions[i + k] ?? 0;
        if (v < (min[k] ?? 0)) min[k] = v;
        if (v > (max[k] ?? 0)) max[k] = v;
      }
  return { min, max };
}

/** Signed volume of a closed mesh (positive when the triangles face outwards). */
export function signedVolume(mesh: Mesh): number {
  let v = 0;
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const a = vertex(mesh, mesh.indices[i] ?? 0);
    const b = vertex(mesh, mesh.indices[i + 1] ?? 0);
    const c = vertex(mesh, mesh.indices[i + 2] ?? 0);
    v += dot(a, cross(b, c)) / 6;
  }
  return v;
}
