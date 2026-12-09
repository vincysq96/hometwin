import {
  ceilingRegion,
  centroid,
  pointInPolygon,
  roofFaces,
  type RoofFace,
  wallHeightAt,
  wallPieces,
  wallTopProfile,
  wallYaw,
  stairGeometry,
  type P2,
} from '@hometwin/editor-core';
import type {
  Beam,
  Floor,
  HomeGeometry,
  Room,
  Skylight,
  Stair,
  Wall,
} from '@hometwin/scene-schema';
import { Matrix4, Quaternion, ShapeUtils, Vector2, Vector3 } from 'three';

/**
 * Pure builders for the M6 structures in 3D (sloped wall tops, ceilings, beams, skylights,
 * stairs, stairwells). They return plain numbers so they can be unit-tested without WebGL; the
 * React meshes in StructureMeshes.tsx only wrap them.
 */

const EPS = 1e-6;

/** A solid piece of wall as a polygon in the wall's own plane: u along the wall from its start,
 *  v up from the floor. It is extruded by the wall thickness. */
export interface WallPrism {
  key: string;
  outline: [number, number][];
}

/** Placement of a wall's local frame in world space (u → along the wall, v → up). */
export function wallFrame(wall: Wall, elevation: number) {
  return {
    position: [wall.start.x, elevation, wall.start.z] as [number, number, number],
    rotationY: wallYaw(wall),
  };
}

/**
 * Solid pieces of a wall with openings cut out. Pieces that reach the top of the wall follow the
 * ceiling of the rooms it bounds (attic walls get a sloped or stepped top, gable ends a peak);
 * pieces below windows keep their flat top.
 */
export function wallPrisms(wall: Wall, openings: Floor['openings'], rooms: readonly Room[]) {
  const profile = wallTopProfile(wall, rooms);
  const out: WallPrism[] = [];
  wallPieces(wall, openings).forEach((p, i) => {
    const key = `${wall.id}-${i}`;
    if (p.top < wall.height - EPS) {
      out.push({
        key,
        outline: [
          [p.from, p.bottom],
          [p.to, p.bottom],
          [p.to, p.top],
          [p.from, p.top],
        ],
      });
      return;
    }
    // Top follows the profile: its own break points inside the piece, plus both ends.
    const ts = [
      p.from,
      ...profile.map((q) => q.t).filter((t) => t > p.from + EPS && t < p.to - EPS),
      p.to,
    ];
    const tops = ts.map((t) => Math.max(wallHeightAt(profile, t), p.bottom));
    if (tops.every((h) => h <= p.bottom + 1e-3)) return; // the ceiling is below this piece
    const top: [number, number][] = ts.map((t, k) => [t, tops[k] ?? p.bottom]);
    out.push({ key, outline: [[p.from, p.bottom], [p.to, p.bottom], ...top.reverse()] });
  });
  return out;
}

/** Triangles of a horizontal or sloped surface: positions are xyz triples in world space. */
export interface Surface {
  key: string;
  positions: number[];
  indices: number[];
}

function triangulate(
  key: string,
  contour: readonly P2[],
  holes: readonly (readonly P2[])[],
  y: (p: P2) => number,
  facing: 'up' | 'down',
): Surface | undefined {
  if (contour.length < 3) return undefined;
  const v2 = (ps: readonly P2[]) => ps.map((p) => new Vector2(p.x, p.z));
  // triangulateShape reorders (and may trim) these arrays in place: index into them afterwards.
  const outer = v2(contour);
  const inner = holes.filter((h) => h.length >= 3).map(v2);
  const tris = ShapeUtils.triangulateShape(outer, inner);
  const all = [...outer, ...inner.flat()].map((v) => ({ x: v.x, z: v.y }));
  const positions = all.flatMap((p) => [p.x, y(p), p.z]);
  const indices: number[] = [];
  for (const [a = 0, b = 0, c = 0] of tris) {
    const pa = all[a] as P2;
    const pb = all[b] as P2;
    const pc = all[c] as P2;
    // Normal y of the triangle in x-z (y up): (b-a) × (c-a) has y = dz1·dx2 − dx1·dz2.
    const ny = (pb.z - pa.z) * (pc.x - pa.x) - (pb.x - pa.x) * (pc.z - pa.z);
    const up = ny > 0;
    if (up === (facing === 'up')) indices.push(a, b, c);
    else indices.push(a, c, b);
  }
  return { key, positions, indices };
}

/** A room's ceiling as one patch per plane, facing down (seen from inside the room only, so the
 *  view from above still looks into the rooms). Skylights and stairwells are holes. */
export function ceilingSurfaces(
  room: Room,
  elevation: number,
  holes: readonly (readonly P2[])[] = [],
): Surface[] {
  const { planes } = room.ceiling;
  const out: Surface[] = [];
  planes.forEach((plane, i) => {
    const region = ceilingRegion(room.ceiling, room.outline, i);
    const cut = holes.map((h) => ceilingRegion(room.ceiling, h, i));
    const s = triangulate(
      `${room.id}-ceiling-${i}`,
      region,
      cut,
      (p) => elevation + plane.a * p.x + plane.b * p.z + plane.c,
      'down',
    );
    if (s && s.indices.length) out.push(s);
  });
  return out;
}

/** Plan rectangle of a skylight (same convention as editor-core's skylightIssues). */
export function skylightOutline(sky: Skylight): P2[] {
  const c = Math.cos(sky.rotation);
  const s = Math.sin(sky.rotation);
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([u = 0, v = 0]) => ({
    x: sky.center.x + (u * sky.width * c) / 2 - (v * sky.length * s) / 2,
    z: sky.center.z + (u * sky.width * s) / 2 + (v * sky.length * c) / 2,
  }));
}

/** The glass of a skylight, lying in the ceiling plane above its centre. */
export function skylightGlass(room: Room, sky: Skylight, elevation: number): Surface | undefined {
  const plane = room.ceiling.planes.reduce((best, p) => {
    const h = (q: typeof p) => q.a * sky.center.x + q.b * sky.center.z + q.c;
    return h(p) < h(best) - EPS ? p : best;
  });
  return triangulate(
    `${sky.id}-glass`,
    skylightOutline(sky),
    [],
    (p) => elevation + plane.a * p.x + plane.b * p.z + plane.c - 0.01,
    'down',
  );
}

/** Stairwells of the floor above that open into this room's ceiling. */
export function stairwellsAbove(geometry: HomeGeometry, floor: Floor, room: Room): P2[][] {
  const above = geometry.floors
    .filter((f) => f.elevation > floor.elevation + EPS)
    .sort((a, b) => a.elevation - b.elevation)[0];
  return (above?.voids ?? [])
    .filter((v) => pointInPolygon(centroid(v.outline), room.outline))
    .map((v) => [...v.outline]);
}

/** Stairwells cut out of a room's floor (only those entirely inside the room). */
export function floorHoles(floor: Floor, room: Room): P2[][] {
  return (floor.voids ?? [])
    .filter((v) => v.outline.every((p) => pointInPolygon(p, room.outline)))
    .map((v) => [...v.outline]);
}

/** A beam as a box: centre, orientation (length along local X, height along local Y, which is as
 *  vertical as the beam allows) and size. */
export function beamBox(beam: Beam, elevation: number) {
  const a = new Vector3(beam.start.x, beam.start.y, beam.start.z);
  const b = new Vector3(beam.end.x, beam.end.y, beam.end.z);
  const x = b.clone().sub(a);
  const length = x.length();
  x.normalize();
  const z = new Vector3().crossVectors(x, new Vector3(0, 1, 0));
  if (z.lengthSq() < EPS) z.set(0, 0, 1); // vertical post
  z.normalize();
  const y = new Vector3().crossVectors(z, x).normalize();
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
  const mid = a.add(b).multiplyScalar(0.5);
  return {
    position: [mid.x, elevation + mid.y, mid.z] as [number, number, number],
    quaternion: [q.x, q.y, q.z, q.w] as [number, number, number, number],
    size: [length, beam.height, beam.width] as [number, number, number],
  };
}

/** Steps and landings of a stair as world-space boxes; none when the floor it leads to is
 *  missing or not higher. */
export function stairBoxes(geometry: HomeGeometry, floor: Floor, stair: Stair) {
  const to = geometry.floors.find((f) => f.id === stair.toFloorId);
  const rise = to ? to.elevation - floor.elevation : 0;
  if (rise <= EPS) return [];
  const g = stairGeometry(stair, rise);
  return [...g.steps, ...g.landings].map((b, i) => ({
    key: `${stair.id}-${i}`,
    position: [b.center.x, floor.elevation + b.center.y, b.center.z] as [number, number, number],
    // editor-core turns plan +X towards +Z; three.js yaw turns +X towards −Z.
    rotationY: -b.rotationY,
    size: [b.size.x, b.size.y, b.size.z] as [number, number, number],
  }));
}

/**
 * A roof slab (M10) as one closed solid: the underside on the ceiling plane, the top `thickness`
 * above it, and the edges (eaves and verges) closing them.
 */
export function roofSolid(face: RoofFace, elevation: number): Surface | undefined {
  const under = (p: P2) => elevation + face.plane.a * p.x + face.plane.b * p.z + face.plane.c;
  const bottom = triangulate(`${face.key}-under`, face.outline, [], under, 'down');
  const top = triangulate(
    `${face.key}-top`,
    face.outline,
    [],
    (p) => under(p) + face.thickness,
    'up',
  );
  if (!bottom || !top) return undefined;
  const positions = [...bottom.positions, ...top.positions];
  const indices = [...bottom.indices, ...top.indices.map((i) => i + bottom.positions.length / 3)];
  const n = face.outline.length;
  face.outline.forEach((a, i) => {
    const b = face.outline[(i + 1) % n] as P2;
    const base = positions.length / 3;
    positions.push(
      a.x,
      under(a),
      a.z,
      b.x,
      under(b),
      b.z,
      b.x,
      under(b) + face.thickness,
      b.z,
      a.x,
      under(a) + face.thickness,
      a.z,
    );
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  return { key: face.key, positions, indices };
}

/** The roof slabs over the floor's attic rooms (none on flat-ceiling rooms or covered ones). */
export function roofSurfaces(geometry: HomeGeometry, floor: Floor): Surface[] {
  return roofFaces(geometry, floor).flatMap((f) => roofSolid(f, floor.elevation) ?? []);
}
