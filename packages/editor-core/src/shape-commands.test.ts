import { validateScene } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import { gableCeiling, heightAt } from './ceiling';
import { addOpening, addRectRoom, updateRoom, type Command } from './commands';
import { polygonArea } from './geometry';
import { createHistory, execute, type History } from './history';
import { counterIds } from './ids';
import { composeScene, emptyGeometry, emptyVariant } from './scene';
import {
  addPolygonRoom,
  cornersOf,
  insertCorner,
  moveCorner,
  outlineProblem,
  removeCorner,
} from './shape-commands';

const L = [
  { x: 0, z: 0 },
  { x: 6, z: 0 },
  { x: 6, z: 3 },
  { x: 3, z: 3 },
  { x: 3, z: 6 },
  { x: 0, z: 6 },
];

function start(): { h: History; run: (c: Command) => void; get: () => History } {
  const ctx = { ids: counterIds() };
  let h = createHistory(composeScene(emptyGeometry('f0'), emptyVariant()));
  const run = (c: Command) => {
    const r = execute(h, c, ctx);
    if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.issues ?? [])}`);
    h = r.history;
  };
  return { h, run, get: () => h };
}
const floor = (h: History) => h.present.geometry.floors[0];
const valid = (h: History) => {
  expect(validateScene(h.present).ok).toBe(true);
};

describe('polygon rooms', () => {
  it('adds an L-shaped room with one wall per side', () => {
    const { run, get } = start();
    run(addPolygonRoom({ floorId: 'f0', name: 'Living', type: 'living', outline: L, height: 2.7 }));
    const room = floor(get()).rooms[0];
    expect(room?.outline).toHaveLength(6);
    expect(polygonArea(room?.outline ?? [])).toBeCloseTo(27);
    expect(floor(get()).walls).toHaveLength(6);
    valid(get());
  });

  it('normalises winding and rejects broken outlines', () => {
    const { run, get } = start();
    run(
      addPolygonRoom({
        floorId: 'f0',
        name: 'Cw',
        type: 'other',
        outline: [...L].reverse(),
        height: 2.5,
      }),
    );
    expect(floor(get()).rooms[0]?.outline[1]).toEqual({ x: 6, z: 0 }); // counter-clockwise again
    expect(
      outlineProblem([
        { x: 0, z: 0 },
        { x: 1, z: 0 },
      ]),
    ).toMatch(/3 corners/);
    expect(
      outlineProblem([
        { x: 0, z: 0 },
        { x: 2, z: 2 },
        { x: 2, z: 0 },
        { x: 0, z: 2 },
      ]),
    ).toMatch(/crosses/);
    expect(
      outlineProblem([
        { x: 0, z: 0 },
        { x: 0.5, z: 0 },
        { x: 0.5, z: 0.5 },
      ]),
    ).toMatch(/too small/);
    expect(
      outlineProblem([
        { x: 0, z: 0 },
        { x: 0, z: 0 },
        { x: 1, z: 1 },
      ]),
    ).toMatch(/same place/);
    const r = execute(
      get(),
      addPolygonRoom({
        floorId: 'f0',
        name: 'X',
        type: 'other',
        outline: [
          { x: 0, z: 0 },
          { x: 2, z: 2 },
          { x: 2, z: 0 },
          { x: 0, z: 2 },
        ],
        height: 2.5,
      }),
      { ids: counterIds() },
    );
    expect(r.ok).toBe(false);
  });
});

describe('editing corners', () => {
  it('a corner shared by two rooms moves both rooms and all walls touching it', () => {
    const { run, get } = start();
    run(
      addRectRoom({
        floorId: 'f0',
        name: 'A',
        type: 'other',
        origin: { x: 0, z: 0 },
        width: 4,
        depth: 3,
        height: 2.7,
      }),
    );
    run(
      addRectRoom({
        floorId: 'f0',
        name: 'B',
        type: 'other',
        origin: { x: 4, z: 0 },
        width: 3,
        depth: 3,
        height: 2.7,
      }),
    );
    run(moveCorner('f0', { x: 4, z: 3 }, { x: 4.5, z: 3 }, 'drag-1'));
    run(moveCorner('f0', { x: 4.5, z: 3 }, { x: 5, z: 3 }, 'drag-1'));
    const f = floor(get());
    expect(f.rooms.every((r) => r.outline.some((p) => p.x === 5 && p.z === 3))).toBe(true);
    expect(
      f.walls.filter((w) => [w.start, w.end].some((p) => p.x === 5 && p.z === 3)),
    ).toHaveLength(4);
    expect(get().past).toHaveLength(3); // two rooms + the whole drag as one undo step
    valid(get());
  });

  it('turns a rectangle into an L: add corners, then move them', () => {
    const { run, get } = start();
    run(
      addRectRoom({
        floorId: 'f0',
        name: 'R',
        type: 'other',
        origin: { x: 0, z: 0 },
        width: 6,
        depth: 6,
        height: 2.7,
      }),
    );
    const roomId = floor(get()).rooms[0]?.id as string;
    run(insertCorner(roomId, 1, { x: 6, z: 3 })); // on the east side
    run(insertCorner(roomId, 3, { x: 3, z: 6 })); // on the south side (index shifted by one)
    expect(floor(get()).rooms[0]?.outline).toHaveLength(6);
    expect(floor(get()).walls).toHaveLength(6);
    run(moveCorner('f0', { x: 6, z: 6 }, { x: 3, z: 3 }));
    expect(polygonArea(floor(get()).rooms[0]?.outline ?? [])).toBeCloseTo(27);
    valid(get());
  });

  it('splitting a wall keeps its door on the right half; shrinking clamps or drops openings', () => {
    const { run, get } = start();
    run(
      addRectRoom({
        floorId: 'f0',
        name: 'R',
        type: 'other',
        origin: { x: 0, z: 0 },
        width: 6,
        depth: 4,
        height: 2.7,
      }),
    );
    const f0 = floor(get());
    const north = f0.walls[0]?.id as string; // (0,0) → (6,0)
    run(
      addOpening({
        wallId: north,
        kind: 'door',
        offset: 4,
        width: 0.9,
        height: 2.1,
        sillHeight: 0,
      }),
    );
    run(insertCorner(f0.rooms[0]?.id as string, 0, { x: 3, z: 0 }));
    const [door] = floor(get()).openings;
    const host = floor(get()).walls.find((w) => w.id === door?.wallId);
    expect(host?.start).toEqual({ x: 3, z: 0 });
    expect(door?.offset).toBe(1);
    run(moveCorner('f0', { x: 6, z: 0 }, { x: 4.5, z: 0 })); // east half becomes 1.5 m: door clamped
    expect(floor(get()).openings[0]?.offset).toBeCloseTo(0.6);
    run(moveCorner('f0', { x: 4.5, z: 0 }, { x: 3.5, z: 0 })); // 0.5 m: the 0.9 m door no longer fits
    expect(floor(get()).openings).toEqual([]);
    valid(get());
  });

  it('removing a corner merges its two walls; refuses to go below a triangle', () => {
    const { run, get } = start();
    run(addPolygonRoom({ floorId: 'f0', name: 'L', type: 'other', outline: L, height: 2.7 }));
    const id = floor(get()).rooms[0]?.id as string;
    run(removeCorner(id, 3)); // (3,3): the L becomes a pentagon
    expect(floor(get()).rooms[0]?.outline).toHaveLength(5);
    expect(floor(get()).walls).toHaveLength(5);
    valid(get());
    const tri = start();
    tri.run(
      addPolygonRoom({
        floorId: 'f0',
        name: 'T',
        type: 'other',
        outline: [
          { x: 0, z: 0 },
          { x: 3, z: 0 },
          { x: 0, z: 3 },
        ],
        height: 2.7,
      }),
    );
    const r = execute(tri.get(), removeCorner(floor(tri.get()).rooms[0]?.id as string, 0), {
      ids: counterIds(),
    });
    expect(r.ok).toBe(false);
  });

  it('moves that would make a room cross itself are refused', () => {
    const { run, get } = start();
    run(
      addRectRoom({
        floorId: 'f0',
        name: 'R',
        type: 'other',
        origin: { x: 0, z: 0 },
        width: 4,
        depth: 4,
        height: 2.7,
      }),
    );
    const r = execute(get(), moveCorner('f0', { x: 4, z: 4 }, { x: -2, z: 2 }), {
      ids: counterIds(),
    });
    expect(r.ok).toBe(false);
  });

  it('a gable ceiling stays centred when the room changes shape', () => {
    const { run, get } = start();
    run(
      addRectRoom({
        floorId: 'f0',
        name: 'Attic',
        type: 'bedroom',
        origin: { x: 0, z: 0 },
        width: 6,
        depth: 6,
        height: 3.4,
      }),
    );
    const room = floor(get()).rooms[0];
    run(updateRoom(room?.id as string, { ceiling: gableCeiling(room?.outline ?? [], 1, 3.4, 0) }));
    run(moveCorner('f0', { x: 6, z: 6 }, { x: 6, z: 8 }));
    run(moveCorner('f0', { x: 0, z: 6 }, { x: 0, z: 8 }));
    const c = floor(get()).rooms[0]?.ceiling;
    expect(c && heightAt(c, { x: 2, z: 4 })).toBeCloseTo(3.4); // ridge moved to z = 4
    expect(cornersOf(get().present, 'f0')).toHaveLength(4);
    valid(get());
  });
});
