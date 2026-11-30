import { parseScene, type Floor, type Room } from '@hometwin/scene-schema';
import sample from '@hometwin/scene-schema/fixtures/valid/v2-two-floors-attic.json';
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  beamBox,
  ceilingSurfaces,
  floorHoles,
  skylightGlass,
  skylightOutline,
  stairBoxes,
  stairwellsAbove,
  wallPrisms,
  type Surface,
} from './structure3d';

const parsed = parseScene(sample);
if (!parsed.ok) throw new Error('fixture invalid');
const scene = parsed.value;
const [ground, attic] = scene.geometry.floors as [Floor, Floor];
const atticRoom = attic.rooms[0] as Room;
const hall = ground.rooms.find((r) => r.id === 'room-hall') as Room;

/** Plan area of a surface and whether every triangle faces down. */
function measure(s: Surface) {
  let area = 0;
  let down = true;
  for (let i = 0; i < s.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => (s.indices[i + k] ?? 0) * 3);
    const p = (o = 0) => ({ x: s.positions[o] ?? 0, z: s.positions[o + 2] ?? 0 });
    const [pa, pb, pc] = [p(a), p(b), p(c)];
    const ny = (pb.z - pa.z) * (pc.x - pa.x) - (pb.x - pa.x) * (pc.z - pa.z);
    area += Math.abs(ny) / 2;
    if (ny > 1e-9) down = false;
  }
  return { area, down };
}

const heights = (s: Surface) => s.positions.filter((_, i) => i % 3 === 1);

describe('3D structures of the two-floor attic fixture', () => {
  it('attic walls follow the ceiling: knee wall on the eaves, peak on the gable ends', () => {
    const south = wallPrisms(attic.walls[0] as Floor['walls'][number], attic.openings, attic.rooms);
    expect(south).toHaveLength(1);
    expect(Math.max(...(south[0]?.outline.map(([, v]) => v) ?? []))).toBeCloseTo(1.0);
    const east = wallPrisms(attic.walls[1] as Floor['walls'][number], attic.openings, attic.rooms);
    const top = east[0]?.outline ?? [];
    expect(Math.max(...top.map(([, v]) => v))).toBeCloseTo(3.4);
    expect(top.some(([u, v]) => Math.abs(u - 3) < 1e-6 && Math.abs(v - 3.4) < 1e-6)).toBe(true);
    expect(top.filter(([u]) => u === 0 || u === 6).map(([, v]) => v)).toEqual(
      expect.arrayContaining([0, 1]),
    );
  });

  it('ground-floor walls keep their flat height', () => {
    for (const w of ground.walls) {
      for (const p of wallPrisms(w, ground.openings, ground.rooms)) {
        expect(Math.max(...p.outline.map(([, v]) => v))).toBeCloseTo(2.7);
      }
    }
  });

  it('the attic ceiling covers the room minus the skylight, faces down, at the right heights', () => {
    const patches = ceilingSurfaces(
      atticRoom,
      attic.elevation,
      (atticRoom.skylights ?? []).map(skylightOutline),
    );
    const total = patches.reduce((sum, s) => sum + measure(s).area, 0);
    expect(total).toBeCloseTo(36 - 0.78 * 1.18, 6);
    expect(patches.every((s) => measure(s).down)).toBe(true);
    const ys = patches.flatMap(heights);
    expect(Math.min(...ys)).toBeCloseTo(attic.elevation + 1.0);
    expect(Math.max(...ys)).toBeCloseTo(attic.elevation + 3.4);
  });

  it('the stairwell opens the hall ceiling below and the attic floor above', () => {
    const wells = stairwellsAbove(scene.geometry, ground, hall);
    expect(wells).toHaveLength(1);
    const patches = ceilingSurfaces(hall, ground.elevation, wells);
    expect(patches.reduce((s, p) => s + measure(p).area, 0)).toBeCloseTo(9 - 2.2 * 2.3, 6);
    expect(heights(patches[0] as Surface).every((y) => Math.abs(y - 2.7) < 1e-9)).toBe(true);
    expect(stairwellsAbove(scene.geometry, attic, atticRoom)).toEqual([]);
    expect(floorHoles(attic, atticRoom)).toHaveLength(1);
    expect(floorHoles(ground, hall)).toEqual([]);
  });

  it('skylight glass lies in the slope just under the ceiling', () => {
    const sky = atticRoom.skylights?.[0];
    if (!sky) throw new Error('fixture has a skylight');
    const glass = skylightGlass(atticRoom, sky, attic.elevation);
    const ys = heights(glass as Surface);
    // centre z = 1.6 on the south slope (1.0 + 0.8·z), length 1.18 along z
    expect(Math.min(...ys)).toBeCloseTo(attic.elevation + 1 + 0.8 * (1.6 - 0.59) - 0.01, 6);
    expect(Math.max(...ys)).toBeCloseTo(attic.elevation + 1 + 0.8 * (1.6 + 0.59) - 0.01, 6);
  });

  it('beams are boxes along their segment with their height axis upwards', () => {
    for (const beam of atticRoom.beams ?? []) {
      const box = beamBox(beam, attic.elevation);
      const dir = new Vector3(
        beam.end.x - beam.start.x,
        beam.end.y - beam.start.y,
        beam.end.z - beam.start.z,
      );
      expect(box.size[0]).toBeCloseTo(dir.length());
      const q = new Quaternion(...box.quaternion);
      const x = new Vector3(1, 0, 0).applyQuaternion(q);
      expect(x.dot(dir.normalize())).toBeCloseTo(1);
      expect(new Vector3(0, 1, 0).applyQuaternion(q).y).toBeGreaterThan(0.5);
      expect(box.position[1]).toBeGreaterThan(attic.elevation);
    }
  });

  it('stair steps climb from the ground floor to the attic', () => {
    const stair = ground.stairs?.[0];
    if (!stair) throw new Error('fixture has a stair');
    const boxes = stairBoxes(scene.geometry, ground, stair);
    expect(boxes.length).toBeGreaterThanOrEqual(stair.steps - 1);
    const tops = boxes.map((b) => b.position[1] + b.size[1] / 2);
    expect(Math.min(...tops)).toBeGreaterThan(0);
    expect(Math.max(...tops)).toBeLessThanOrEqual(attic.elevation + 1e-6);
    expect(stairBoxes(scene.geometry, ground, { ...stair, toFloorId: 'floor-0' })).toEqual([]);
  });
});
