import type { FurnitureItem, HomeScene, Room, Wall } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import {
  axesFromYaw,
  collidingIds,
  findCollisions,
  furnitureObb,
  obbIntersects,
  wallObbs,
  type Obb,
} from './collision';
import { snapAngle, snapPointToGrid, snapToGrid, snapToWall } from './snap';

const box = (x: number, z: number, hx: number, hz: number, yaw = 0): Obb => ({
  center: { x, z },
  half: { x: hx, z: hz },
  axisX: axesFromYaw(yaw).x,
});

describe('OBB SAT', () => {
  it('overlapping axis-aligned boxes collide', () => {
    expect(obbIntersects(box(0, 0, 1, 1), box(1.5, 0, 1, 1))).toBe(true);
  });

  it('separated boxes do not', () => {
    expect(obbIntersects(box(0, 0, 1, 1), box(3, 0, 1, 1))).toBe(false);
  });

  it('touching faces are not a collision (flush placement)', () => {
    expect(obbIntersects(box(0, 0, 1, 1), box(2, 0, 1, 1))).toBe(false);
  });

  it('rotated boxes: corner gap is detected only by the rotated axes', () => {
    // A 45° square near the corner of another: AABBs overlap, OBBs do not.
    const a = box(0, 0, 1, 1);
    const b = box(2.3, 2.3, 1, 1, Math.PI / 4);
    expect(obbIntersects(a, b)).toBe(false);
    expect(obbIntersects(a, box(1.6, 1.6, 1, 1, Math.PI / 4))).toBe(true);
  });

  it('yaw axes follow the three.js convention', () => {
    const { x, z } = axesFromYaw(Math.PI / 2);
    expect(x.x).toBeCloseTo(0);
    expect(x.z).toBeCloseTo(-1);
    expect(z.x).toBeCloseTo(1);
    expect(z.z).toBeCloseTo(0);
  });
});

const wall: Wall = {
  id: 'w1',
  start: { x: 0, z: 0 },
  end: { x: 5, z: 0 },
  thickness: 0.2,
  height: 2.7,
};

const item = (id: string, x: number, z: number, rotationY = 0): FurnitureItem => ({
  id,
  assetId: 'a',
  floorId: 'f',
  position: { x, y: 0, z },
  rotationY,
  scale: { x: 1, y: 1, z: 1 },
  dimensions: { x: 2, y: 0.8, z: 0.9 },
});

const scene = (
  furniture: FurnitureItem[],
  openings: HomeScene['geometry']['floors'][0]['openings'] = [],
): HomeScene => ({
  schemaVersion: 2,
  geometry: {
    schemaVersion: 2,
    floors: [{ id: 'f', name: 'F', level: 0, elevation: 0, rooms: [], walls: [wall], openings }],
  },
  variant: { schemaVersion: 2, furniture, materials: [] },
});

describe('scene collisions', () => {
  it('reports furniture/furniture and furniture/wall overlaps', () => {
    const s = scene([item('a', 2, 1), item('b', 3, 1.2), item('c', 2, 0.2)]);
    const c = findCollisions(s);
    expect(c).toContainEqual({ a: 'a', b: 'b', kind: 'furniture' });
    expect(c).toContainEqual({ a: 'c', b: 'w1', kind: 'wall' });
    expect(collidingIds(s)).toEqual(new Set(['a', 'b', 'c']));
  });

  it('furniture flush against the wall face does not collide', () => {
    expect(findCollisions(scene([item('a', 2, 0.1 + 0.45)]))).toEqual([]);
  });

  it('a door opening is passable, a window is not', () => {
    const door = {
      id: 'o',
      wallId: 'w1',
      kind: 'door' as const,
      offset: 1,
      width: 2.5,
      height: 2.1,
      sillHeight: 0,
    };
    expect(findCollisions(scene([item('a', 2.25, 0.2)], [door]))).toEqual([]);
    const win = { ...door, kind: 'window' as const, sillHeight: 0.9, height: 1.2 };
    expect(findCollisions(scene([item('a', 2.25, 0.2)], [win]))).toHaveLength(1);
    expect(wallObbs(wall, [door])).toHaveLength(2);
  });

  it('flags furniture taller than a sloped ceiling above it', () => {
    // Shed ceiling over a 6×6 room: 1.0 m at z = 0 rising 0.4 per metre to 3.4 m at z = 6.
    const room: Room = {
      id: 'attic',
      name: 'Attic',
      type: 'bedroom',
      outline: [
        { x: 0, z: 0 },
        { x: 6, z: 0 },
        { x: 6, z: 6 },
        { x: 0, z: 6 },
      ] as Room['outline'],
      ceiling: {
        planes: [{ a: 0, b: 0.4, c: 1 }] as Room['ceiling']['planes'],
        preset: { kind: 'custom' },
      },
    };
    const tall = (id: string, z: number): FurnitureItem => ({
      ...item(id, 3, z),
      dimensions: { x: 1, y: 2, z: 0.6 },
    });
    const s = scene([tall('low', 1), tall('high', 5)]);
    s.geometry.floors[0].rooms.push(room);
    expect(findCollisions(s)).toEqual([{ a: 'low', b: 'attic', kind: 'ceiling' }]);
    expect(collidingIds(s)).toEqual(new Set(['low']));
  });

  it('respects scale', () => {
    const big = { ...item('a', 0, 0), scale: { x: 2, y: 1, z: 1 } };
    expect(furnitureObb(big).half.x).toBe(2);
  });
});

describe('snapping', () => {
  it('grid', () => {
    expect(snapToGrid(1.234, 0.1)).toBe(1.2);
    expect(snapToGrid(1.234, 0)).toBe(1.234);
    expect(snapPointToGrid({ x: 0.26, z: -0.74 }, 0.25)).toEqual({ x: 0.25, z: -0.75 });
    expect(snapAngle(0.3)).toBeCloseTo(Math.PI / 12);
  });

  it('puts the back of the item flush against the nearest wall, facing into the room', () => {
    const snap = snapToWall(item('a', 2, 0.75, 1), [wall]);
    expect(snap?.wallId).toBe('w1');
    expect(snap?.position).toEqual({ x: 2, z: 0.55 }); // 0.1 half thickness + 0.45 half depth
    expect(Math.sin(snap?.rotationY ?? 9)).toBeCloseTo(0); // front +Z points into the room (+Z)
    expect(Math.cos(snap?.rotationY ?? 9)).toBeCloseTo(1);
  });

  it('on the other side of the wall it faces -Z', () => {
    const snap = snapToWall(item('a', 2, -0.7), [wall]);
    expect(snap?.position).toEqual({ x: 2, z: -0.55 });
    expect(Math.cos(snap?.rotationY ?? 0)).toBeCloseTo(-1);
  });

  it('does nothing when far from walls or beyond the wall ends', () => {
    expect(snapToWall(item('a', 2, 3), [wall])).toBeUndefined();
    expect(snapToWall(item('a', 7, 0.6), [wall])).toBeUndefined();
  });

  it('picks the closest of several walls', () => {
    const w2: Wall = { ...wall, id: 'w2', start: { x: 0, z: 1.3 }, end: { x: 5, z: 1.3 } };
    expect(snapToWall(item('a', 2, 0.62), [w2, wall])?.wallId).toBe('w1');
  });
});
