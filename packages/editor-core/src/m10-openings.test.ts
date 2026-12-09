import type { Floor, HomeScene } from '@hometwin/scene-schema';
import { validateScene } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import { shedCeiling } from './ceiling';
import { addOpening, addRectRoom, updateOpening, updateRoom, type Command } from './commands';
import { createHistory, execute, type History } from './history';
import { counterIds } from './ids';
import { HEAD_CLEARANCE, fitOpening, fitUnder, openingTop, openingsAboveCeiling } from './openings';
import { composeScene, emptyGeometry, emptyVariant } from './scene';

/** A 6×6 m attic: shed ceiling 1.0 m on the west side (x = 0), 2.7 m on the east side. */
function attic() {
  const ctx = { ids: counterIds() };
  let h: History = createHistory(composeScene(emptyGeometry('f0'), emptyVariant()));
  const run = (c: Command) => {
    const r = execute(h, c, ctx);
    if (!r.ok) throw new Error(r.error);
    h = r.history;
  };
  run(
    addRectRoom({
      floorId: 'f0',
      name: 'Attic',
      type: 'bedroom',
      origin: { x: 0, z: 0 },
      width: 6,
      depth: 6,
      height: 2.7,
    }),
  );
  const room = h.present.geometry.floors[0].rooms[0];
  if (!room) throw new Error('room');
  run(updateRoom(room.id, { ceiling: shedCeiling(room.outline, 1, 2.7, 0) }));
  return { run, get: () => h.present };
}
const floorOf = (s: HomeScene): Floor => s.geometry.floors[0];
/** The wall along x = 0 (low side) and one along z = 0 (rising from west to east). */
const walls = (s: HomeScene) => {
  const f = floorOf(s);
  const west = f.walls.find((w) => w.start.x === 0 && w.end.x === 0);
  const south = f.walls.find((w) => w.start.z === 0 && w.end.z === 0);
  if (!west || !south) throw new Error('walls');
  return { west, south };
};

describe('openings under sloped ceilings (M10)', () => {
  it('measures the lowest wall top across the opening', () => {
    const { get } = attic();
    const f = floorOf(get());
    const { west, south } = walls(get());
    expect(openingTop(f, { wallId: west.id, offset: 1, width: 1 })).toBeCloseTo(1);
    // Along the south wall the top rises 1.7 m over 6 m; the opening's low end decides.
    const startX = Math.min(south.start.x, south.end.x);
    expect(startX).toBe(0);
    const at = (x: number) => 1 + (1.7 * x) / 6;
    const fromStart = south.start.x === 0;
    const offset = 2;
    const lowX = fromStart ? offset : 6 - offset - 1;
    expect(openingTop(f, { wallId: south.id, offset, width: 1 })).toBeCloseTo(at(lowX));
    expect(openingTop(f, { wallId: 'nope', offset: 0, width: 1 })).toBe(Infinity);
  });

  it('fits a window under a low wall when it is added', () => {
    const { run, get } = attic();
    const { west } = walls(get());
    run(
      addOpening({
        wallId: west.id,
        kind: 'window',
        offset: 2,
        width: 1,
        height: 1.2,
        sillHeight: 0.9,
      }),
    );
    const o = floorOf(get()).openings[0];
    expect(o?.sillHeight).toBeCloseTo(0.75);
    expect(o?.height).toBeCloseTo(0.2);
    expect(openingsAboveCeiling(floorOf(get()))).toEqual([]);
    expect(validateScene(get()).ok).toBe(true);
  });

  it('clamps an edit that would push the head above the slope', () => {
    const { run, get } = attic();
    const { south } = walls(get());
    run(
      addOpening({
        wallId: south.id,
        kind: 'door',
        offset: 4.5,
        width: 0.9,
        height: 2,
        sillHeight: 0,
      }),
    );
    const id = floorOf(get()).openings[0]?.id ?? '';
    const top = openingTop(floorOf(get()), { wallId: south.id, offset: 4.5, width: 0.9 });
    run(updateOpening(id, { height: 2.6 }));
    const o = floorOf(get()).openings[0];
    expect((o?.height ?? 0) + (o?.sillHeight ?? 0)).toBeCloseTo(top - HEAD_CLEARANCE);
    // Moving it towards the low side lowers it again.
    run(updateOpening(id, { offset: 0.5 }));
    const moved = floorOf(get()).openings[0];
    const lowTop = openingTop(floorOf(get()), { wallId: south.id, offset: 0.5, width: 0.9 });
    expect((moved?.height ?? 0) + (moved?.sillHeight ?? 0)).toBeLessThanOrEqual(
      lowTop - HEAD_CLEARANCE + 1e-9,
    );
  });

  it('reports openings left above the ceiling when the ceiling changes', () => {
    const ctx = { ids: counterIds() };
    let h: History = createHistory(composeScene(emptyGeometry('f0'), emptyVariant()));
    const run = (c: Command) => {
      const r = execute(h, c, ctx);
      if (!r.ok) throw new Error(r.error);
      h = r.history;
    };
    run(
      addRectRoom({
        floorId: 'f0',
        name: 'R',
        type: 'bedroom',
        origin: { x: 0, z: 0 },
        width: 6,
        depth: 6,
        height: 2.7,
      }),
    );
    const f = floorOf(h.present);
    const west = f.walls.find((w) => w.start.x === 0 && w.end.x === 0);
    run(
      addOpening({
        wallId: west?.id ?? '',
        kind: 'window',
        offset: 2,
        width: 1,
        height: 1.2,
        sillHeight: 0.9,
      }),
    );
    const room = floorOf(h.present).rooms[0];
    run(updateRoom(room?.id ?? '', { ceiling: shedCeiling(room?.outline ?? [], 1, 2.7, 0) }));
    const over = openingsAboveCeiling(floorOf(h.present));
    expect(over).toHaveLength(1);
    expect(over[0]?.top).toBeCloseTo(1);
    const o = floorOf(h.present).openings[0];
    if (!o) throw new Error('opening');
    const fitted = fitOpening(floorOf(h.present), o);
    expect(fitted.sillHeight + fitted.height).toBeCloseTo(1 - HEAD_CLEARANCE);
    // An opening that fits is returned as is; so is one on an unknown wall.
    expect(fitOpening(floorOf(h.present), fitted)).toBe(fitted);
    const stray = { ...o, wallId: 'nope' };
    expect(fitOpening(floorOf(h.present), stray)).toBe(stray);
  });

  it('shrinks the height first, then lowers the sill', () => {
    expect(fitUnder({ height: 1, sillHeight: 0.5 }, 2)).toEqual({ height: 1, sillHeight: 0.5 });
    expect(fitUnder({ height: 1.2, sillHeight: 0.9 }, 1.85)).toEqual({
      height: 0.9,
      sillHeight: 0.9,
    });
    expect(fitUnder({ height: 1.2, sillHeight: 0.9 }, 0.95)).toEqual({
      height: 0.2,
      sillHeight: 0.7,
    });
    // Lower than the minimum height: what is left, from the floor.
    expect(fitUnder({ height: 2, sillHeight: 0 }, 0.15)).toEqual({ height: 0.1, sillHeight: 0 });
  });
});
