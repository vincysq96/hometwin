import type { Floor } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import { addRectRoom } from './commands';
import { draftTargets, snapDraftPoint, type DraftContext } from './draft-snap';
import { createHistory, execute } from './history';
import { counterIds } from './ids';
import { composeScene, emptyGeometry, emptyVariant } from './scene';

/** One 4×3 m room at the origin: corners (0,0) (4,0) (4,3) (0,3). */
function floor(): Floor {
  const h = createHistory(composeScene(emptyGeometry('f0'), emptyVariant()));
  const r = execute(
    h,
    addRectRoom({
      floorId: 'f0',
      name: 'R',
      type: 'living',
      origin: { x: 0, z: 0 },
      width: 4,
      depth: 3,
      height: 2.7,
    }),
    { ids: counterIds() },
  );
  if (!r.ok) throw new Error(r.error);
  return r.history.present.geometry.floors[0];
}
const ctx = (
  draft: DraftContext['draft'] = [],
  extra: Partial<DraftContext> = {},
): DraftContext => ({
  ...draftTargets(floor()),
  draft,
  gridStep: 0.5,
  ...extra,
});

describe('snapping while drawing (M10)', () => {
  it('collects each corner once, walls included', () => {
    const t = draftTargets(floor());
    expect(t.corners).toHaveLength(4);
    expect(t.walls).toHaveLength(4);
  });

  it('snaps to an existing corner first', () => {
    const s = snapDraftPoint({ x: 4.1, z: 2.85 }, ctx());
    expect(s).toEqual({ point: { x: 4, z: 3 }, kind: 'corner', guides: [] });
  });

  it('snaps onto a wall when near it', () => {
    const s = snapDraftPoint({ x: 4.12, z: 1.33 }, ctx());
    expect(s.kind).toBe('wall');
    expect(s.point).toEqual({ x: 4, z: 1.33 });
  });

  it('keeps right angles with the previous corner', () => {
    const s = snapDraftPoint({ x: 6.13, z: 5.07 }, ctx([{ x: 4, z: 5 }]));
    expect(s.kind).toBe('axis');
    expect(s.point).toEqual({ x: 6, z: 5 });
    expect(s.guides).toEqual([
      [
        { x: 4, z: 5 },
        { x: 6, z: 5 },
      ],
    ]);
  });

  it('closes square on the first corner', () => {
    const draft = [
      { x: 5, z: 5 },
      { x: 8, z: 5 },
      { x: 8, z: 7 },
    ];
    // Near x of the first corner and z of the previous one: the missing corner of the rectangle.
    const s = snapDraftPoint({ x: 5.1, z: 6.9 }, ctx(draft));
    expect(s.point).toEqual({ x: 5, z: 7 });
    expect(s.kind).toBe('axis');
    expect(s.guides).toHaveLength(2);
    // Clicking near the first corner closes the drawing.
    expect(snapDraftPoint({ x: 5.1, z: 5.1 }, ctx(draft)).kind).toBe('corner');
  });

  it('meets a wall on the right-angle line', () => {
    // Previous corner at z = 1.5 east of the room: heading west, the point lands on the wall x = 4.
    const s = snapDraftPoint({ x: 4.2, z: 1.6 }, ctx([{ x: 7, z: 1.5 }]));
    expect(s).toEqual({
      point: { x: 4, z: 1.5 },
      kind: 'wall',
      guides: [
        [
          { x: 7, z: 1.5 },
          { x: 4, z: 1.5 },
        ],
      ],
    });
  });

  it('falls back to the grid, and Alt places freely', () => {
    expect(snapDraftPoint({ x: 7.3, z: 8.8 }, ctx())).toEqual({
      point: { x: 7.5, z: 9 },
      kind: 'grid',
      guides: [],
    });
    expect(snapDraftPoint({ x: 4.1, z: 2.85 }, ctx([], { free: true }))).toEqual({
      point: { x: 4.1, z: 2.85 },
      kind: 'free',
      guides: [],
    });
  });
});
