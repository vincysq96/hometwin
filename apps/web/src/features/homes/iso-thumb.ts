import type { HomeGeometry } from '@hometwin/scene-schema';

/**
 * Isometric "dollhouse" drawing of a home's lowest floor for the homes gallery (M7): plinth,
 * room floors, walls cut at `cut` metres with dark caps. Pure: it returns polygons in screen
 * space, already in painter's order (far to near), so the SVG only draws them.
 */
export type ThumbKind = 'plinth-top' | 'plinth-side' | 'floor' | 'wall-side' | 'wall-cap';

export interface ThumbPoly {
  kind: ThumbKind;
  points: [number, number][];
}

const COS = Math.cos(Math.PI / 6);
const SIN = Math.sin(Math.PI / 6);

/** World (x, y up, z) → screen (u right, v down); the viewer looks from +x, +z, above. */
export function project(x: number, y: number, z: number): [number, number] {
  return [(x - z) * COS, (x + z) * SIN - y];
}

type V3 = [number, number, number];

export function isoThumb(
  geometry: HomeGeometry,
  { cut = 1.2, plinth = 0.4 } = {},
): { polys: ThumbPoly[]; viewBox: [number, number, number, number] } {
  const floor = geometry.floors.reduce((a, b) => (b.elevation < a.elevation ? b : a));
  const polys: ThumbPoly[] = [];
  const face = (kind: ThumbKind, pts: V3[]) => {
    polys.push({ kind, points: pts.map(([x, y, z]) => project(x, y, z)) });
  };

  // Plinth: sides facing the viewer (outward normal towards +x or +z), then the top.
  for (const r of floor.rooms) {
    const n = r.outline.length;
    const ccw = signedArea(r.outline) > 0;
    for (let i = 0; i < n; i++) {
      const a = r.outline[i];
      const b = r.outline[(i + 1) % n];
      if (!a || !b) continue;
      // Outward normal of edge a→b in the x–z plane.
      const nx = ccw ? b.z - a.z : a.z - b.z;
      const nz = ccw ? a.x - b.x : b.x - a.x;
      if (nx + nz <= 1e-9) continue;
      face('plinth-side', [
        [a.x, 0, a.z],
        [b.x, 0, b.z],
        [b.x, -plinth, b.z],
        [a.x, -plinth, a.z],
      ]);
    }
  }
  for (const r of floor.rooms) {
    face(
      'floor',
      r.outline.map((p) => [p.x, 0, p.z]),
    );
  }

  // Walls as boxes, far to near; each draws its visible sides and its cap.
  const walls = [...floor.walls].sort(
    (a, b) =>
      a.start.x + a.end.x + a.start.z + a.end.z - (b.start.x + b.end.x + b.start.z + b.end.z),
  );
  for (const w of walls) {
    const dx = w.end.x - w.start.x;
    const dz = w.end.z - w.start.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    const h = Math.min(cut, w.height);
    const ox = (-dz / len) * (w.thickness / 2);
    const oz = (dx / len) * (w.thickness / 2);
    const c: [number, number][] = [
      [w.start.x + ox, w.start.z + oz],
      [w.end.x + ox, w.end.z + oz],
      [w.end.x - ox, w.end.z - oz],
      [w.start.x - ox, w.start.z - oz],
    ];
    for (let i = 0; i < 4; i++) {
      const a = c[i] ?? [0, 0];
      const b = c[(i + 1) % 4] ?? [0, 0];
      // c is ordered so that its outward normals are (b.z − a.z, a.x − b.x) or the opposite:
      // pick the side using the box centre.
      const mx = (a[0] + b[0]) / 2 - (w.start.x + w.end.x) / 2;
      const mz = (a[1] + b[1]) / 2 - (w.start.z + w.end.z) / 2;
      if (mx + mz <= 1e-9) continue;
      face('wall-side', [
        [a[0], 0, a[1]],
        [b[0], 0, b[1]],
        [b[0], h, b[1]],
        [a[0], h, a[1]],
      ]);
    }
    face(
      'wall-cap',
      c.map(([x, z]) => [x, h, z]),
    );
  }

  const us = polys.flatMap((p) => p.points.map(([u]) => u));
  const vs = polys.flatMap((p) => p.points.map(([, v]) => v));
  if (!us.length) return { polys, viewBox: [-1, -1, 2, 2] };
  const pad = 0.6;
  const minU = Math.min(...us) - pad;
  const minV = Math.min(...vs) - pad;
  return {
    polys,
    viewBox: [minU, minV, Math.max(...us) + pad - minU, Math.max(...vs) + pad - minV],
  };
}

function signedArea(poly: readonly { x: number; z: number }[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    if (p && q) a += p.x * q.z - q.x * p.z;
  }
  return a / 2;
}
