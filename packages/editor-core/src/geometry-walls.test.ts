import type { Opening, Wall } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import {
  bounds,
  centroid,
  normalize,
  normalizeAngle,
  pointInPolygon,
  polygonArea,
  projectOnSegment,
  rectangle,
  signedArea,
} from './geometry';
import { pointAlongWall, wallLength, wallNormal, wallPieces, wallYaw } from './walls';

const square = rectangle({ x: 0, z: 0 }, 4, 3);

describe('polygons', () => {
  it('area and centroid of a rectangle', () => {
    expect(polygonArea(square)).toBe(12);
    expect(signedArea([...square].reverse())).toBe(-signedArea(square));
    expect(centroid(square)).toEqual({ x: 2, z: 1.5 });
  });

  it('centroid of a degenerate polygon falls back to the vertex mean', () => {
    expect(
      centroid([
        { x: 0, z: 0 },
        { x: 2, z: 0 },
      ]),
    ).toEqual({ x: 1, z: 0 });
  });

  it('point in polygon', () => {
    expect(pointInPolygon({ x: 1, z: 1 }, square)).toBe(true);
    expect(pointInPolygon({ x: 5, z: 1 }, square)).toBe(false);
  });

  it('bounds', () => {
    expect(bounds(square)).toEqual({ minX: 0, maxX: 4, minZ: 0, maxZ: 3 });
    expect(bounds([])).toBeUndefined();
  });
});

describe('vectors and angles', () => {
  it('normalises, including the zero vector', () => {
    expect(normalize({ x: 3, z: 4 }).x).toBeCloseTo(0.6);
    expect(normalize({ x: 3, z: 4 }).z).toBeCloseTo(0.8);
    expect(normalize({ x: 0, z: 0 })).toEqual({ x: 0, z: 0 });
  });

  it('projects onto segments with clamping', () => {
    const s = { start: { x: 0, z: 0 }, end: { x: 10, z: 0 } };
    expect(projectOnSegment({ x: 3, z: 2 }, s)).toEqual({
      point: { x: 3, z: 0 },
      t: 0.3,
      distance: 2,
    });
    expect(projectOnSegment({ x: -5, z: 0 }, s).t).toBe(0);
    expect(projectOnSegment({ x: 1, z: 1 }, { start: { x: 0, z: 0 }, end: { x: 0, z: 0 } }).t).toBe(
      0,
    );
  });

  it.each([
    [3 * Math.PI, Math.PI],
    [-Math.PI, Math.PI],
    [Math.PI / 2, Math.PI / 2],
    [(-3 * Math.PI) / 2, Math.PI / 2],
  ])('normalizeAngle(%f) = %f', (input, out) => {
    expect(normalizeAngle(input)).toBeCloseTo(out);
  });
});

const wall: Wall = {
  id: 'w',
  start: { x: 0, z: 0 },
  end: { x: 6, z: 0 },
  thickness: 0.2,
  height: 2.7,
};
const op = (o: Partial<Opening>): Opening => ({
  id: 'o',
  wallId: 'w',
  kind: 'window',
  offset: 1,
  width: 1,
  height: 1.2,
  sillHeight: 0.9,
  ...o,
});

describe('walls', () => {
  it('basic measures', () => {
    expect(wallLength(wall)).toBe(6);
    expect(wallNormal(wall)).toEqual({ x: 0, z: -1 });
    expect(pointAlongWall(wall, 2)).toEqual({ x: 2, z: 0 });
    expect(wallYaw({ start: { x: 0, z: 0 }, end: { x: 0, z: 1 } })).toBeCloseTo(-Math.PI / 2);
  });

  it('a wall without openings is one piece', () => {
    expect(wallPieces(wall, [])).toEqual([{ from: 0, to: 6, bottom: 0, top: 2.7 }]);
  });

  it('a window leaves pieces left, right, below and above', () => {
    const pieces = wallPieces(wall, [op({})]);
    expect(pieces).toEqual([
      { from: 0, to: 1, bottom: 0, top: 2.7 },
      { from: 1, to: 2, bottom: 0, top: 0.9 },
      { from: 1, to: 2, bottom: 2.1, top: 2.7 },
      { from: 2, to: 6, bottom: 0, top: 2.7 },
    ]);
    const solid = pieces.reduce((s, p) => s + (p.to - p.from) * (p.top - p.bottom), 0);
    expect(solid).toBeCloseTo(6 * 2.7 - 1 * 1.2);
  });

  it('a full-height door leaves no piece above', () => {
    const pieces = wallPieces(wall, [
      op({ kind: 'door', sillHeight: 0, height: 2.7, offset: 0, width: 1 }),
    ]);
    expect(pieces).toEqual([{ from: 1, to: 6, bottom: 0, top: 2.7 }]);
  });

  it('ignores other walls, clamps out-of-range and merges overlapping openings', () => {
    const pieces = wallPieces(wall, [
      op({ wallId: 'other' }),
      op({ offset: 5.5, width: 2 }),
      op({ offset: 1, width: 2, kind: 'door', sillHeight: 0, height: 2 }),
      op({ offset: 2, width: 2 }),
    ]);
    for (const p of pieces) {
      expect(p.to).toBeGreaterThan(p.from);
      expect(p.top).toBeGreaterThan(p.bottom);
      expect(p.to).toBeLessThanOrEqual(6);
    }
    expect(pieces[0]).toEqual({ from: 0, to: 1, bottom: 0, top: 2.7 });
  });
});
