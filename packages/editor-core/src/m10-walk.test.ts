import type { HomeScene } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import { addOpening, addRectRoom, type Command } from './commands';
import { createHistory, execute, type History } from './history';
import { counterIds } from './ids';
import { addFloor, addStair } from './level-commands';
import { composeScene, emptyGeometry, emptyVariant } from './scene';
import { MAX_STEP_UP, groundAt, walkStep, type WalkState } from './walk';

/**
 * Two 6×6 m floors (2.95 m apart) and a straight stair on the ground floor: it starts at (1, 3),
 * climbs east 4 m in 16 steps, 0.9 m wide.
 */
function home() {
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
    width: 6,
    depth: 6,
    height: 2.7,
  };
  run(addRectRoom({ floorId: 'f0', ...room }));
  let up = '';
  run(addFloor({ name: 'First' }, (id) => (up = id)));
  run(addRectRoom({ floorId: up, ...room }));
  run(
    addStair('f0', {
      kind: 'straight',
      toFloorId: up,
      origin: { x: 1, z: 3 },
      rotation: 0,
      width: 0.9,
      run: 4,
      steps: 16,
      turn: 'right',
    }),
  );
  return { run, get: (): HomeScene => h.present, up };
}

/** Walks in small steps along a straight line, as the 3D view does frame after frame. */
function walk(scene: HomeScene, from: WalkState, to: { x: number; z: number }, step = 0.05) {
  let s = from;
  const n = Math.ceil(Math.hypot(to.x - s.position.x, to.z - s.position.z) / step);
  const start = s.position;
  const heights: number[] = [];
  for (let i = 1; i <= n; i++) {
    s = walkStep(scene, s, {
      x: start.x + ((to.x - start.x) * i) / n,
      z: start.z + ((to.z - start.z) * i) / n,
    });
    heights.push(s.feet);
  }
  return { state: s, heights };
}

describe('walking up and down stairs (M10)', () => {
  it('reads the ground on the steps and on the floor', () => {
    const { get } = home();
    const f0 = get().geometry.floors[0];
    expect(groundAt(get(), f0, { x: 0.5, z: 3 })).toBe(0);
    // Second step: tread 0.25 m, riser 2.95 / 16.
    expect(groundAt(get(), f0, { x: 1.3, z: 3 })).toBeCloseTo((2 * 2.95) / 16, 3);
    expect(groundAt(get(), f0, { x: 1.3, z: 4 })).toBe(0); // beside the stair
  });

  it('climbs step by step and arrives on the upper floor', () => {
    const { get, up } = home();
    const start: WalkState = { floorId: 'f0', position: { x: 0.5, z: 3 }, feet: 0 };
    const { state, heights } = walk(get(), start, { x: 5.4, z: 3 });
    expect(state.floorId).toBe(up);
    expect(state.feet).toBeCloseTo(2.95, 3);
    // Never more than one riser at a time, never down while climbing.
    for (let i = 1; i < heights.length; i++) {
      const d = (heights[i] ?? 0) - (heights[i - 1] ?? 0);
      expect(d).toBeGreaterThanOrEqual(-1e-9);
      expect(d).toBeLessThanOrEqual(MAX_STEP_UP);
    }
  });

  it('goes back down to the ground floor', () => {
    const { get, up } = home();
    const top: WalkState = { floorId: up, position: { x: 5.4, z: 3 }, feet: 2.95 };
    const { state } = walk(get(), top, { x: 0.5, z: 3 });
    expect(state.floorId).toBe('f0');
    expect(state.feet).toBe(0);
  });

  it('does not climb onto the side of a high step', () => {
    const { get } = home();
    const beside: WalkState = { floorId: 'f0', position: { x: 4.5, z: 4 }, feet: 0 };
    // Step at x = 4.5 is about 2.2 m up: walking north into it is blocked.
    const s = walkStep(get(), beside, { x: 4.5, z: 3.4 });
    expect(s).toBe(beside);
  });

  it('stops at walls but goes through doors', () => {
    const { run, get } = home();
    const f0 = get().geometry.floors[0];
    const east = f0.walls.find((w) => w.start.x === 6 && w.end.x === 6);
    if (!east) throw new Error('wall');
    const near: WalkState = { floorId: 'f0', position: { x: 5.5, z: 1 }, feet: 0 };
    expect(walkStep(get(), near, { x: 5.9, z: 1 })).toBe(near);
    // Moving away from the wall is allowed.
    const close: WalkState = { floorId: 'f0', position: { x: 5.85, z: 1 }, feet: 0 };
    expect(walkStep(get(), close, { x: 5.6, z: 1 }).position).toEqual({ x: 5.6, z: 1 });
    // A door on that wall lets the walker through.
    const doorFrom = Math.min(east.start.z, east.end.z) === east.start.z ? 0.5 : 6 - 0.5 - 0.9;
    run(
      addOpening({
        wallId: east.id,
        kind: 'door',
        offset: doorFrom,
        width: 0.9,
        height: 2,
        sillHeight: 0,
      }),
    );
    expect(walkStep(get(), near, { x: 5.9, z: 0.95 }).position).toEqual({ x: 5.9, z: 0.95 });
  });

  it('leaves the state alone on an unknown floor', () => {
    const { get } = home();
    const lost: WalkState = { floorId: 'nope', position: { x: 1, z: 1 }, feet: 0 };
    expect(walkStep(get(), lost, { x: 2, z: 1 })).toBe(lost);
  });
});
