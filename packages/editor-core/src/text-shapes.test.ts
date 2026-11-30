import { validateScene } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import { polygonArea } from './geometry';
import { execute, createHistory } from './history';
import { counterIds } from './ids';
import { roomsFromParsed } from './room-builder';
import { composeScene, emptyGeometry, emptyVariant } from './scene';
import { outlineProblem } from './shape-commands';
import { parsedOutline, parseRoomsText, type Corner, type Side } from './text-parser';

describe('L and U rooms from text', () => {
  it('reads an L with its cut-out corner (Italian and English)', () => {
    const it1 = parseRoomsText('soggiorno a L 6x5, rientro 2x2 a nord-est, finestra a nord');
    expect(it1.rooms[0]?.shape).toEqual({
      kind: 'L',
      notchWidth: 2,
      notchDepth: 2,
      corner: 'north-east',
    });
    expect(it1.warnings).toEqual([]);
    const en = parseRoomsText('living room L-shaped 6x5, notch 1.5x2 south west');
    expect(en.rooms[0]?.shape).toEqual({
      kind: 'L',
      notchWidth: 1.5,
      notchDepth: 2,
      corner: 'south-west',
    });
  });

  it('reads a U with its cut-out side; defaults and refuses impossible cut-outs with a warning', () => {
    expect(parseRoomsText('salone a U 8x6, rientro 3x2 a sud').rooms[0]?.shape).toEqual({
      kind: 'U',
      notchWidth: 3,
      notchDepth: 2,
      side: 'south',
    });
    const dflt = parseRoomsText('cucina a L 4x4');
    expect(dflt.rooms[0]?.shape).toMatchObject({ kind: 'L', notchWidth: 2, notchDepth: 2 });
    expect(dflt.warnings[0]).toMatch(/cut-out size not given/);
    const bad = parseRoomsText('cucina a L 4x4, rientro 5x1 a nord-est');
    expect(bad.rooms[0]?.shape).toBeUndefined(); // falls back to the rectangle
    expect(bad.warnings[0]).toMatch(/smaller than the room/);
    expect(parseRoomsText('camera 4x3').rooms[0]?.shape).toBeUndefined();
  });

  it('every corner and side gives a valid outline with the right area', () => {
    for (const corner of ['north-east', 'north-west', 'south-east', 'south-west'] as Corner[]) {
      const o = parsedOutline({
        width: 6,
        depth: 5,
        shape: { kind: 'L', notchWidth: 2, notchDepth: 1, corner },
      });
      expect(outlineProblem(o)).toBeUndefined();
      expect(polygonArea(o)).toBeCloseTo(28);
    }
    for (const side of ['north', 'south', 'east', 'west'] as Side[]) {
      const o = parsedOutline({
        width: 8,
        depth: 6,
        shape: { kind: 'U', notchWidth: 2, notchDepth: 1.5, side },
      });
      expect(outlineProblem(o)).toBeUndefined();
      expect(polygonArea(o)).toBeCloseTo(45);
    }
  });

  it('builds the L room with its walls, putting the window on the longest north-facing wall', () => {
    const { rooms } = parseRoomsText(
      'soggiorno a L 6x5, rientro 2x2 a nord-est, finestra a nord larga 1,2 m',
    );
    const r = execute(
      createHistory(composeScene(emptyGeometry('f0'), emptyVariant())),
      roomsFromParsed(rooms, 'f0'),
      {
        ids: counterIds(),
      },
    );
    if (!r.ok) throw new Error(r.error);
    const floor = r.history.present.geometry.floors[0];
    expect(polygonArea(floor.rooms[0]?.outline ?? [])).toBeCloseTo(26);
    expect(floor.walls).toHaveLength(6);
    const window = floor.openings[0];
    const host = floor.walls.find((w) => w.id === window?.wallId);
    expect(host && [host.start.z, host.end.z]).toEqual([0, 0]); // the 4 m wall at z = 0
    expect(validateScene(r.history.present).ok).toBe(true);
  });
});
