import { validateScene } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import { gableCeiling } from './ceiling';
import { addFurniture, addRectRoom, updateRoom, type Command } from './commands';
import { createHistory, execute, type History } from './history';
import { counterIds } from './ids';
import {
  addFloor,
  addSkylight,
  addStair,
  deleteFloor,
  deleteSkylight,
  deleteStair,
  duplicateFloor,
  setBeams,
  storeyHeight,
  updateFloor,
  updateSkylight,
  updateStair,
} from './level-commands';
import { composeScene, emptyGeometry, emptyVariant } from './scene';
import { beamsAcross } from './structures';

function setup() {
  const ctx = { ids: counterIds() };
  let h: History = createHistory(composeScene(emptyGeometry('f0'), emptyVariant()));
  const run = (c: Command) => {
    const r = execute(h, c, ctx);
    if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.issues ?? [])}`);
    h = r.history;
  };
  const tryRun = (c: Command) => execute(h, c, ctx).ok;
  run(
    addRectRoom({
      floorId: 'f0',
      name: 'Living',
      type: 'living',
      origin: { x: 0, z: 0 },
      width: 6,
      depth: 6,
      height: 2.7,
    }),
  );
  return { run, tryRun, get: () => h.present };
}
const floor = (s: ReturnType<ReturnType<typeof setup>['get']>, id: string) =>
  s.geometry.floors.find((f) => f.id === id);
const stairSpec = {
  kind: 'straight' as const,
  toFloorId: '',
  origin: { x: 1, z: 1 },
  rotation: Math.PI / 2,
  width: 0.9,
  run: 4,
  steps: 16,
  turn: 'right' as const,
};

describe('floors', () => {
  it('adds a floor one storey up (tallest ceiling + slab)', () => {
    const { run, get } = setup();
    let id = '';
    run(addFloor({ name: 'First floor' }, (x) => (id = x)));
    const f1 = floor(get(), id);
    expect(f1?.level).toBe(1);
    expect(f1?.elevation).toBeCloseTo(2.95);
    expect(storeyHeight(floor(get(), 'f0') as never)).toBeCloseTo(2.95);
    expect(validateScene(get()).ok).toBe(true);
  });

  it('duplicates a floor with new ids for everything', () => {
    const { run, get } = setup();
    let id = '';
    run(duplicateFloor('f0', 'Copy', (x) => (id = x)));
    const [a, b] = [floor(get(), 'f0'), floor(get(), id)];
    expect(b?.rooms).toHaveLength(1);
    expect(b?.walls).toHaveLength(4);
    expect(b?.rooms[0]?.id).not.toBe(a?.rooms[0]?.id);
    expect(validateScene(get()).ok).toBe(true);
  });

  it('deleting a floor removes stairs leading to it, their stairwells and its furniture', () => {
    const { run, tryRun, get } = setup();
    let up = '';
    run(addFloor({ name: 'Attic' }, (x) => (up = x)));
    run(addStair('f0', { ...stairSpec, toFloorId: up }));
    run(
      addRectRoom({
        floorId: up,
        name: 'Attic',
        type: 'bedroom',
        origin: { x: 0, z: 0 },
        width: 6,
        depth: 6,
        height: 2.4,
      }),
    );
    run(
      addFurniture({
        assetId: 'bed',
        floorId: up,
        position: { x: 3, y: 0, z: 3 },
        dimensions: { x: 1.6, y: 0.6, z: 2 },
      }),
    );
    run(deleteFloor(up));
    expect(get().geometry.floors).toHaveLength(1);
    expect(floor(get(), 'f0')?.stairs).toBeUndefined();
    expect(get().variant.furniture).toEqual([]);
    expect(tryRun(deleteFloor('f0'))).toBe(false); // the last floor stays
    expect(validateScene(get()).ok).toBe(true);
  });
});

describe('stairs and stairwells', () => {
  it('a stair opens its stairwell in the floor above, which follows and disappears with it', () => {
    const { run, tryRun, get } = setup();
    let up = '';
    run(addFloor({ name: 'Attic' }, (x) => (up = x)));
    let sid = '';
    run(addStair('f0', { ...stairSpec, toFloorId: up }, (x) => (sid = x)));
    const well = floor(get(), up)?.voids?.[0];
    expect(well?.id).toBe(`${sid}-void`);
    expect(Math.max(...(well?.outline ?? []).map((p) => p.z))).toBeCloseTo(5); // 4 m run from z = 1
    run(updateStair(sid, { origin: { x: 2, z: 1 } }));
    expect(Math.min(...(floor(get(), up)?.voids?.[0]?.outline ?? []).map((p) => p.x))).toBeCloseTo(
      1.55,
    );
    run(updateFloor(up, { elevation: 3.2 })); // regenerated, still one void
    expect(floor(get(), up)?.voids).toHaveLength(1);
    expect(validateScene(get()).ok).toBe(true);
    run(deleteStair(sid));
    expect(floor(get(), up)?.voids).toBeUndefined();
    expect(tryRun(addStair('f0', { ...stairSpec, toFloorId: 'f0' }))).toBe(false); // must go up
    expect(tryRun(addStair('f0', { ...stairSpec, toFloorId: 'nope' }))).toBe(false);
  });
});

describe('refused commands', () => {
  it('unknown ids, the last floor and a stair below its floor are refused without changes', () => {
    const { run, tryRun, get } = setup();
    const before = get();
    expect(tryRun(deleteFloor('f0'))).toBe(false); // the only floor
    expect(tryRun(deleteFloor('nope'))).toBe(false);
    expect(tryRun(duplicateFloor('nope', 'X'))).toBe(false);
    expect(tryRun(setBeams('nope', []))).toBe(false);
    expect(
      tryRun(addSkylight('nope', { center: { x: 1, z: 1 }, width: 0.6, length: 0.9, rotation: 0 })),
    ).toBe(false);
    expect(tryRun(updateSkylight('nope', { width: 1 }))).toBe(false);
    expect(tryRun(deleteSkylight('nope'))).toBe(false);
    expect(tryRun(updateStair('nope', { steps: 3 }))).toBe(false);
    expect(tryRun(deleteStair('nope'))).toBe(false);
    expect(get()).toBe(before);
    // A user-drawn void survives stairwell regeneration; a stair edited with a merge key.
    let up = '';
    run(addFloor({ name: 'Up', elevation: 3 }, (x) => (up = x)));
    expect(floor(get(), up)?.elevation).toBe(3);
    let sid = '';
    run(addStair('f0', { ...stairSpec, toFloorId: up }, (x) => (sid = x)));
    const cmd = updateStair(sid, { steps: 17 }, 'drag-1');
    expect(cmd.mergeKey).toBe('drag-1');
    run(cmd);
    // Raising the stair's floor above the one it leads to is refused (stairs only climb).
    expect(tryRun(updateFloor('f0', { elevation: 4 }))).toBe(false);
    expect(floor(get(), 'f0')?.elevation).toBe(0);
  });
});

describe('beams and skylights', () => {
  it('sets generated beams with fresh ids, and clears them', () => {
    const { run, get } = setup();
    const room = floor(get(), 'f0')?.rooms[0];
    if (!room) throw new Error('no room');
    const beams = beamsAcross(
      { outline: room.outline, ceiling: room.ceiling },
      Math.PI / 2,
      1,
      { width: 0.1, height: 0.2 },
      (n) => `tmp${n}`,
    );
    run(
      setBeams(
        room.id,
        beams.map(({ id: _id, ...b }) => b),
      ),
    );
    const stored = floor(get(), 'f0')?.rooms[0]?.beams ?? [];
    expect(stored).toHaveLength(6);
    expect(stored.every((b) => !b.id.startsWith('tmp'))).toBe(true);
    expect(validateScene(get()).ok).toBe(true);
    run(setBeams(room.id, []));
    expect(floor(get(), 'f0')?.rooms[0]).not.toHaveProperty('beams');
  });

  it('adds, edits and deletes a skylight on a gable', () => {
    const { run, get } = setup();
    const room = floor(get(), 'f0')?.rooms[0];
    if (!room) throw new Error('no room');
    run(updateRoom(room.id, { ceiling: gableCeiling(room.outline, 1, 3.4, 0) }));
    let id = '';
    run(
      addSkylight(
        room.id,
        { center: { x: 2, z: 1.5 }, width: 0.78, length: 1.18, rotation: 0 },
        (x) => (id = x),
      ),
    );
    run(updateSkylight(id, { center: { x: 4, z: 1.5 }, width: 0.66 }, 'drag'));
    const sky = floor(get(), 'f0')?.rooms[0]?.skylights?.[0];
    expect(sky).toMatchObject({ id, center: { x: 4, z: 1.5 }, width: 0.66 });
    expect(validateScene(get()).ok).toBe(true);
    run(deleteSkylight(id));
    expect(floor(get(), 'f0')?.rooms[0]).not.toHaveProperty('skylights');
  });
});
