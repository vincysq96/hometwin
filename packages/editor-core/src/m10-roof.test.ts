import type { Floor, HomeScene } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import { flatCeiling, gableCeiling, heightAt, planeAt } from './ceiling';
import { addRectRoom, updateRoom, type Command } from './commands';
import { polygonArea } from './geometry';
import { createHistory, execute, type History } from './history';
import { counterIds } from './ids';
import { addFloor } from './level-commands';
import { ROOF_OVERHANG, isSloped, offsetOutline, roofFaces, roofedRooms } from './roof';
import { composeScene, emptyGeometry, emptyVariant } from './scene';

/** Ground floor 8×6 m, and an attic above it with a gable ceiling (eaves 1 m, ridge 3.4 m). */
function house(withAttic = true) {
  const ctx = { ids: counterIds() };
  let h: History = createHistory(composeScene(emptyGeometry('f0'), emptyVariant()));
  const run = (c: Command) => {
    const r = execute(h, c, ctx);
    if (!r.ok) throw new Error(r.error);
    h = r.history;
  };
  const room = {
    name: 'R',
    type: 'living' as const,
    origin: { x: 0, z: 0 },
    width: 8,
    depth: 6,
    height: 2.7,
  };
  run(addRectRoom({ floorId: 'f0', ...room }));
  let up = '';
  if (withAttic) {
    run(addFloor({ name: 'Attic' }, (id) => (up = id)));
    run(addRectRoom({ floorId: up, ...room, type: 'bedroom' }));
    const attic = h.present.geometry.floors.find((f) => f.id === up)?.rooms[0];
    if (!attic) throw new Error('attic');
    run(updateRoom(attic.id, { ceiling: gableCeiling(attic.outline, 1, 3.4, 0) }));
  }
  return { get: (): HomeScene => h.present, up };
}
const floorOf = (s: HomeScene, id: string) => s.geometry.floors.find((f) => f.id === id) as Floor;

describe('roof from the attic ceilings (M10)', () => {
  it('roofs only sloped rooms with nothing above them', () => {
    const { get, up } = house();
    const s = get();
    expect(roofedRooms(s.geometry, floorOf(s, 'f0'))).toEqual([]); // flat, and the attic is above
    expect(roofedRooms(s.geometry, floorOf(s, up))).toHaveLength(1);
    expect(roofFaces(house(false).get().geometry, floorOf(house(false).get(), 'f0'))).toEqual([]);
    expect(isSloped(flatCeiling(2.7))).toBe(false);
  });

  it('gives a gable two slabs that cover the room with the overhang', () => {
    const { get, up } = house();
    const f = floorOf(get(), up);
    const faces = roofFaces(get().geometry, f);
    expect(faces).toHaveLength(2);
    // Walls 0.1 m thick (the default): the slabs reach 0.05 + 0.3 m beyond the room.
    const reach = 0.05 + ROOF_OVERHANG;
    const xs = faces.flatMap((r) => r.outline.map((p) => p.x));
    const zs = faces.flatMap((r) => r.outline.map((p) => p.z));
    expect(Math.min(...xs)).toBeCloseTo(-reach);
    expect(Math.max(...xs)).toBeCloseTo(8 + reach);
    expect(Math.min(...zs)).toBeCloseTo(-reach);
    expect(Math.max(...zs)).toBeCloseTo(6 + reach);
    const area = faces.reduce((a, r) => a + polygonArea(r.outline), 0);
    expect(area).toBeCloseTo((8 + 2 * reach) * (6 + 2 * reach), 3);
    // Each slab lies on its ceiling plane: on the room, the roof underside is the ceiling.
    const room = f.rooms[0];
    if (!room) throw new Error('room');
    for (const face of faces) {
      const mid = face.outline.reduce(
        (m, p) => ({ x: m.x + p.x / face.outline.length, z: m.z + p.z / face.outline.length }),
        { x: 0, z: 0 },
      );
      expect(planeAt(face.plane, mid)).toBeCloseTo(heightAt(room.ceiling, mid));
    }
  });

  it('offsets outlines outwards in either orientation', () => {
    const square = [
      { x: 0, z: 0 },
      { x: 2, z: 0 },
      { x: 2, z: 2 },
      { x: 0, z: 2 },
    ];
    const out = offsetOutline(square, 0.5);
    expect(out[0]?.x).toBeCloseTo(-0.5);
    expect(out[0]?.z).toBeCloseTo(-0.5);
    expect(polygonArea(out)).toBeCloseTo(9);
    expect(polygonArea(offsetOutline([...square].reverse(), 0.5))).toBeCloseTo(9);
    // An L keeps its inner corner mitred (area of the L grown by 0.5 on every side).
    const l = [
      { x: 0, z: 0 },
      { x: 4, z: 0 },
      { x: 4, z: 2 },
      { x: 2, z: 2 },
      { x: 2, z: 4 },
      { x: 0, z: 4 },
    ];
    expect(polygonArea(offsetOutline(l, 0.5))).toBeCloseTo(5 * 3 + 3 * 2);
  });
});
