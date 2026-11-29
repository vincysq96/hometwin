import type { HomeScene } from '@hometwin/scene-schema';
import { validateScene } from '@hometwin/scene-schema';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addFurniture,
  addOpening,
  addRectRoom,
  addWall,
  batch,
  deleteFurniture,
  deleteOpening,
  deleteRoom,
  deleteWall,
  duplicateFurniture,
  moveFurniture,
  rotateFurniture,
  updateFurniture,
  updateOpening,
  updateRoom,
  updateWall,
  type Command,
} from './commands';
import {
  canRedo,
  canUndo,
  createHistory,
  execute,
  redo,
  redoLabel,
  reset,
  sealMerge,
  undo,
  undoLabel,
  type History,
} from './history';
import { counterIds, randomIds } from './ids';
import { composeScene, emptyGeometry, emptyVariant, roomAt } from './scene';

let ctx = { ids: counterIds() };
let h: History;

function run(cmd: Command): void {
  const r = execute(h, cmd, ctx);
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.issues ?? [])}`);
  h = r.history;
}

const floor = (s: HomeScene = h.present) => s.geometry.floors[0];

beforeEach(() => {
  ctx = { ids: counterIds() };
  h = createHistory(composeScene(emptyGeometry('f0'), emptyVariant()));
});

const living = {
  floorId: 'f0',
  name: 'Living',
  type: 'living' as const,
  origin: { x: 0, z: 0 },
  width: 5,
  depth: 4,
  height: 2.7,
};

describe('geometry commands', () => {
  it('adds a rectangular room with four closed walls', () => {
    let created: { roomId: string; wallIds: string[] } | undefined;
    run(addRectRoom(living, (c) => (created = c)));
    expect(floor().rooms).toHaveLength(1);
    expect(floor().walls).toHaveLength(4);
    expect(created?.wallIds).toEqual(floor().walls.map((w) => w.id));
    const walls = floor().walls;
    walls.forEach((w, i) => {
      expect(w.end).toEqual(walls[(i + 1) % 4]?.start);
    });
    expect(roomAt(h.present, 'f0', { x: 1, z: 1 })).toBe(created?.roomId);
    expect(roomAt(h.present, 'f0', { x: 9, z: 1 })).toBeUndefined();
  });

  it('rejects non-positive dimensions without touching history', () => {
    const r = execute(h, addRectRoom({ ...living, width: 0 }), ctx);
    expect(r.ok).toBe(false);
    expect(r.history).toBe(h);
  });

  it('adds, edits and deletes walls and openings; deleting a wall removes its openings', () => {
    run(addWall('f0', { x: 0, z: 0 }, { x: 4.0004, z: 0 }));
    const wall = floor().walls[0];
    expect(wall?.end.x).toBe(4); // millimetre rounding
    let openingId = '';
    run(
      addOpening(
        { wallId: wall?.id ?? '', kind: 'door', offset: 1, width: 0.8, height: 2.1, sillHeight: 0 },
        (id) => (openingId = id),
      ),
    );
    run(updateOpening(openingId, { width: 1 }));
    expect(floor().openings[0]?.width).toBe(1);
    run(updateWall(wall?.id ?? '', { end: { x: 5, z: 0 }, height: 3 }));
    expect(floor().walls[0]?.height).toBe(3);
    run(deleteOpening(openingId));
    expect(floor().openings).toEqual([]);
    run(
      addOpening({
        wallId: wall?.id ?? '',
        kind: 'window',
        offset: 1,
        width: 1,
        height: 1,
        sillHeight: 1,
      }),
    );
    run(deleteWall(wall?.id ?? ''));
    expect(floor().walls).toEqual([]);
    expect(floor().openings).toEqual([]);
  });

  it('rejects an opening that would not fit (scene validation)', () => {
    run(addWall('f0', { x: 0, z: 0 }, { x: 2, z: 0 }));
    const r = execute(
      h,
      addOpening({
        wallId: floor().walls[0]?.id ?? '',
        kind: 'door',
        offset: 1.5,
        width: 1,
        height: 2,
        sillHeight: 0,
      }),
      ctx,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues?.[0]?.code).toBe('integrity/opening-out-of-wall');
  });

  it.each([
    ['unknown floor', () => addWall('nope', { x: 0, z: 0 }, { x: 1, z: 0 })],
    ['unknown wall', () => updateWall('nope', { height: 2 })],
    ['unknown wall delete', () => deleteWall('nope')],
    ['unknown opening', () => updateOpening('nope', { width: 1 })],
    ['unknown opening delete', () => deleteOpening('nope')],
    ['unknown room', () => updateRoom('nope', { name: 'x' })],
    ['unknown room delete', () => deleteRoom('nope')],
    ['unknown furniture', () => moveFurniture('nope', 1, 1)],
    ['unknown furniture dup', () => duplicateFurniture('nope')],
    ['nothing to delete', () => deleteFurniture(['nope'])],
    [
      'furniture on unknown floor',
      () =>
        addFurniture({
          assetId: 'a',
          floorId: 'x',
          position: { x: 0, y: 0, z: 0 },
          dimensions: { x: 1, y: 1, z: 1 },
        }),
    ],
  ])('%s is a CommandError, not a crash', (_name, make) => {
    const r = execute(h, make(), ctx);
    expect(r.ok).toBe(false);
  });

  it('renames a room and deleting it unlinks its furniture and materials', () => {
    let roomId = '';
    run(addRectRoom(living, (c) => (roomId = c.roomId)));
    run(updateRoom(roomId, { name: 'Salotto', type: 'living' }));
    expect(floor().rooms[0]?.name).toBe('Salotto');
    run(
      addFurniture({
        assetId: 'sofa',
        floorId: 'f0',
        roomId,
        position: { x: 2, y: 0, z: 2 },
        dimensions: { x: 2, y: 0.8, z: 0.9 },
      }),
    );
    h = {
      ...h,
      present: {
        ...h.present,
        variant: {
          ...h.present.variant,
          materials: [{ targetKind: 'roomFloor', targetId: roomId, materialId: 'oak' }],
        },
      },
    };
    run(deleteRoom(roomId));
    expect(h.present.variant.furniture[0]?.roomId).toBeUndefined();
    expect(h.present.variant.materials).toEqual([]);
  });
});

describe('furniture commands', () => {
  let id = '';
  beforeEach(() => {
    run(addRectRoom(living));
    run(
      addFurniture(
        {
          assetId: 'sofa',
          floorId: 'f0',
          label: 'Sofa',
          position: { x: 2, y: 0, z: 2 },
          rotationY: 7,
          dimensions: { x: 2, y: 0.8, z: 0.9 },
        },
        (i) => (id = i),
      ),
    );
  });

  const item = () => h.present.variant.furniture.find((f) => f.id === id);

  it('normalises rotation and keeps real dimensions', () => {
    expect(item()?.rotationY).toBeCloseTo(7 - 2 * Math.PI);
    expect(item()?.dimensions).toEqual({ x: 2, y: 0.8, z: 0.9 });
  });

  it('moves, rotates, duplicates and deletes', () => {
    run(moveFurniture(id, 3.0001, 1));
    expect(item()?.position).toEqual({ x: 3, y: 0, z: 1 });
    run(rotateFurniture(id, Math.PI / 2));
    expect(item()?.rotationY).toBeCloseTo(Math.PI / 2);
    let copy = '';
    run(duplicateFurniture(id, 0.5, (c) => (copy = c)));
    const dup = h.present.variant.furniture.find((f) => f.id === copy);
    expect(dup?.position).toEqual({ x: 3.5, y: 0, z: 1.5 });
    run(deleteFurniture([id, copy]));
    expect(h.present.variant.furniture).toEqual([]);
  });

  it('locked items cannot be moved until unlocked', () => {
    run(updateFurniture(id, { locked: true }));
    expect(execute(h, moveFurniture(id, 0, 0), ctx).ok).toBe(false);
    run(updateFurniture(id, { locked: false }));
    run(moveFurniture(id, 1, 1));
    let copy = '';
    run(updateFurniture(id, { locked: true }));
    run(duplicateFurniture(id, 0.3, (c) => (copy = c)));
    expect(h.present.variant.furniture.find((f) => f.id === copy)?.locked).toBeUndefined();
  });
});

describe('history', () => {
  it('undo/redo restores exact snapshots, unlimited depth', () => {
    const states = [h.present];
    for (let i = 0; i < 50; i++) {
      run(addWall('f0', { x: i, z: 0 }, { x: i, z: 1 }));
      states.push(h.present);
    }
    for (let i = 50; i > 0; i--) {
      expect(undoLabel(h)).toBe('Add wall');
      h = undo(h);
      expect(h.present).toBe(states[i - 1]);
    }
    expect(canUndo(h)).toBe(false);
    expect(undo(h)).toBe(h);
    h = redo(redo(h));
    expect(h.present).toBe(states[2]);
    expect(redoLabel(h)).toBe('Add wall');
    expect(canRedo(h)).toBe(true);
  });

  it('a new command clears the redo stack', () => {
    run(addWall('f0', { x: 0, z: 0 }, { x: 1, z: 0 }));
    h = undo(h);
    run(addWall('f0', { x: 0, z: 0 }, { x: 2, z: 0 }));
    expect(canRedo(h)).toBe(false);
    expect(redo(h)).toBe(h);
  });

  it('a drag (same mergeKey) is a single undo step until sealed', () => {
    run(addRectRoom(living));
    let id = '';
    run(
      addFurniture(
        {
          assetId: 'a',
          floorId: 'f0',
          position: { x: 1, y: 0, z: 1 },
          dimensions: { x: 1, y: 1, z: 1 },
        },
        (i) => (id = i),
      ),
    );
    const before = h.present;
    for (let i = 0; i < 10; i++) run(moveFurniture(id, 1 + i * 0.1, 1, 'drag-1'));
    h = sealMerge(h);
    run(moveFurniture(id, 4, 1, 'drag-1'));
    h = undo(h);
    expect(h.present.variant.furniture[0]?.position.x).toBeCloseTo(1.9);
    h = undo(h);
    expect(h.present).toBe(before);
    expect(sealMerge(h)).toBe(h);
  });

  it('every present state is schema-valid (property check over random edits)', () => {
    ctx = { ids: randomIds() };
    run(addRectRoom(living));
    const wallIds = floor().walls.map((w) => w.id);
    let seed = 42;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    for (let i = 0; i < 200; i++) {
      const pick = rnd();
      const cmd =
        pick < 0.3
          ? addFurniture({
              assetId: 'a',
              floorId: 'f0',
              position: { x: rnd() * 5, y: 0, z: rnd() * 4 },
              dimensions: { x: 0.5 + rnd(), y: 1, z: 0.5 },
            })
          : pick < 0.6
            ? addOpening({
                wallId: wallIds[Math.floor(rnd() * 4)] ?? '',
                kind: 'window',
                offset: rnd() * 5,
                width: rnd() * 2 + 0.1,
                height: 1,
                sillHeight: rnd() * 2,
              })
            : pick < 0.8 && h.present.variant.furniture.length
              ? moveFurniture(
                  h.present.variant.furniture[0]?.id ?? '',
                  rnd() * 20 - 10,
                  rnd() * 20 - 10,
                )
              : batch('noop-ish', []);
      const r = execute(h, cmd, ctx);
      h = r.history;
      expect(validateScene(h.present).ok).toBe(true);
    }
  });

  it('reset clears history; non-CommandError exceptions propagate', () => {
    run(addWall('f0', { x: 0, z: 0 }, { x: 1, z: 0 }));
    expect(canUndo(reset(h.present))).toBe(false);
    expect(() =>
      execute(
        h,
        {
          label: 'boom',
          run: () => {
            throw new TypeError('bug');
          },
        },
        ctx,
      ),
    ).toThrow(TypeError);
  });
});
