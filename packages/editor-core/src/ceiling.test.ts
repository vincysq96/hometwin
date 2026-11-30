import type { Ceiling, Room, Wall } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import {
  applyPreset,
  ceilingMetrics,
  clipHalfPlane,
  flatCeiling,
  flatHeight,
  gableCeiling,
  heightAt,
  maxHeight,
  profileAlong,
  roomsAlongWall,
  shedCeiling,
  wallHeightAt,
  wallTopProfile,
} from './ceiling';

const rect = (w: number, d: number, x0 = 0, z0 = 0) => [
  { x: x0, z: z0 },
  { x: x0 + w, z: z0 },
  { x: x0 + w, z: z0 + d },
  { x: x0, z: z0 + d },
];
const L = [
  { x: 0, z: 0 },
  { x: 6, z: 0 },
  { x: 6, z: 3 },
  { x: 3, z: 3 },
  { x: 3, z: 6 },
  { x: 0, z: 6 },
];

describe('presets', () => {
  it('flat', () => {
    const c = flatCeiling(2.7);
    expect(heightAt(c, { x: 3, z: 9 })).toBe(2.7);
    expect(flatHeight(c)).toBe(2.7);
  });

  it('shed rises from low to high across the room in the given direction', () => {
    const c = shedCeiling(rect(4, 3), 1, 3, 0); // rises along +X
    expect(heightAt(c, { x: 0, z: 1 })).toBeCloseTo(1);
    expect(heightAt(c, { x: 4, z: 2 })).toBeCloseTo(3);
    expect(heightAt(c, { x: 2, z: 0 })).toBeCloseTo(2);
    expect(flatHeight(c)).toBeUndefined();
    const north = shedCeiling(rect(4, 3), 1, 3, Math.PI / 2); // rises along +Z
    expect(heightAt(north, { x: 1, z: 3 })).toBeCloseTo(3);
  });

  it('gable: eaves on both sides, ridge in the middle (or offset)', () => {
    const c = gableCeiling(rect(6, 6), 1, 3.4, 0); // ridge along X at z = 3
    expect(heightAt(c, { x: 2, z: 0 })).toBeCloseTo(1);
    expect(heightAt(c, { x: 2, z: 6 })).toBeCloseTo(1);
    expect(heightAt(c, { x: 5, z: 3 })).toBeCloseTo(3.4);
    expect(heightAt(c, { x: 5, z: 1.5 })).toBeCloseTo(2.2);
    expect(maxHeight(c, rect(6, 6))).toBeCloseTo(3.4);
    const off = gableCeiling(rect(6, 6), 1, 3.4, 0, 0.25); // ridge at z = 4.5
    expect(heightAt(off, { x: 0, z: 4.5 })).toBeCloseTo(3.4);
    expect(heightAt(off, { x: 0, z: 6 })).toBeCloseTo(1);
  });

  it('applyPreset follows outline changes and keeps custom planes', () => {
    const c = gableCeiling(rect(6, 6), 1, 3.4, 0);
    const wider = applyPreset(c.preset, rect(6, 8), c); // ridge moves to z = 4
    expect(heightAt(wider, { x: 0, z: 4 })).toBeCloseTo(3.4);
    const custom = { ...c, preset: { kind: 'custom' as const } };
    expect(applyPreset(custom.preset, rect(6, 8), custom)).toEqual(custom);
    expect(applyPreset({ kind: 'flat', height: 2.5 }, rect(1, 1), c)).toEqual(flatCeiling(2.5));
    expect(
      heightAt(applyPreset(shedCeiling(rect(4, 3), 1, 3, 0).preset, rect(8, 3), c), { x: 8, z: 0 }),
    ).toBeCloseTo(3);
  });
});

describe('ceilingMetrics (hand-computed)', () => {
  it('flat 5 × 4 m at 2.70 m', () => {
    const m = ceilingMetrics(flatCeiling(2.7), rect(5, 4));
    expect(m.floorArea).toBeCloseTo(20);
    expect(m.volume).toBeCloseTo(54);
    expect(m.averageHeight).toBeCloseTo(2.7);
    expect(m.areaAbove).toBeCloseTo(20);
  });

  it('shed 4 × 3 m from 1.00 to 3.00 m: average 2.00, area ≥ 1.50 where x ≥ 1', () => {
    const m = ceilingMetrics(shedCeiling(rect(4, 3), 1, 3, 0), rect(4, 3));
    expect(m.volume).toBeCloseTo(24);
    expect(m.averageHeight).toBeCloseTo(2);
    expect(m.areaAbove).toBeCloseTo(9);
    expect([m.minHeight, m.maxHeight]).toEqual([expect.closeTo(1), expect.closeTo(3)]);
  });

  it('gable attic 6 × 6 m, eaves 1.00, ridge 3.40: average 2.20, 4.75 m strip ≥ 1.50', () => {
    const m = ceilingMetrics(gableCeiling(rect(6, 6), 1, 3.4, 0), rect(6, 6));
    expect(m.volume).toBeCloseTo(79.2);
    expect(m.averageHeight).toBeCloseTo(2.2);
    expect(m.areaAbove).toBeCloseTo(6 * 4.75); // h ≥ 1.5 from 0.625 m off each eave
  });

  it('a flat cap plane lowers the ridge (collar-tie ceiling)', () => {
    const g = gableCeiling(rect(6, 6), 1, 3.4, 0);
    const capped: Ceiling = {
      ...g,
      planes: [...g.planes, { a: 0, b: 0, c: 2.6 }] as Ceiling['planes'],
    };
    expect(heightAt(capped, { x: 0, z: 3 })).toBeCloseTo(2.6);
    // Cap at 2.6 cuts the ridge strip between z = 2 and z = 4: volume loses 2 × ½ × 1 m × 0.8 m × 6 m.
    expect(ceilingMetrics(capped, rect(6, 6)).volume).toBeCloseTo(79.2 - 4.8);
  });

  it('L-shaped rooms (concave): area 27 m², shed area ≥ 1.50 excludes the x < 1 strip', () => {
    expect(ceilingMetrics(flatCeiling(2.7), L).floorArea).toBeCloseTo(27);
    const shed = shedCeiling(L, 1, 4, 0); // h = 1 + 0.5 x
    const m = ceilingMetrics(shed, L);
    expect(m.areaAbove).toBeCloseTo(27 - 6);
    // ∫ (1 + 0.5x) over the L = 27 + 0.5 · (∫x over 6×3 bottom + ∫x over 3×3 top) = 27 + 0.5 · (54 + 13.5)
    expect(m.volume).toBeCloseTo(27 + 0.5 * (54 + 13.5));
  });

  it('a ceiling dipping below the floor counts no negative volume', () => {
    const m = ceilingMetrics(shedCeiling(rect(4, 1), -1, 3, 0), rect(4, 1));
    expect(m.volume).toBeCloseTo((3 * 3) / 2); // only the part from x = 1 to 4 (triangle 3 m × 3 m)
  });

  it('clipHalfPlane keeps the positive side', () => {
    expect(clipHalfPlane(rect(4, 4), 1, 0, -1).every((p) => p.x >= 1 - 1e-12)).toBe(true);
    expect(clipHalfPlane(rect(1, 1), 1, 0, -5)).toEqual([]);
  });
});

const wall = (id: string, x1: number, z1: number, x2: number, z2: number, height = 3): Wall => ({
  id,
  start: { x: x1, z: z1 },
  end: { x: x2, z: z2 },
  thickness: 0.1,
  height,
});
const room = (id: string, outline: { x: number; z: number }[], ceiling: Room['ceiling']): Room => ({
  id,
  name: id,
  type: 'other',
  outline: outline as Room['outline'],
  ceiling,
});

describe('walls under sloped ceilings', () => {
  it('a gable end wall gets a peak; side walls follow the eaves', () => {
    const attic = room('a', rect(6, 6), gableCeiling(rect(6, 6), 1, 3.4, 0));
    const gableEnd = wallTopProfile(wall('w', 0, 0, 0, 6), [attic]);
    expect(gableEnd.map((p) => [p.t, Number(p.h.toFixed(6))])).toEqual([
      [0, 1],
      [3, 3.4],
      [6, 1],
    ]);
    const side = wallTopProfile(wall('s', 0, 0, 6, 0), [attic]);
    expect(side.map((p) => p.h)).toEqual([expect.closeTo(1), expect.closeTo(1)]);
    expect(wallHeightAt(gableEnd, 1.5)).toBeCloseTo(2.2);
  });

  it('a wall touching no room keeps its own height; parallel walls elsewhere do not count', () => {
    const r = room('a', rect(6, 6), flatCeiling(2.5));
    expect(wallTopProfile(wall('free', 10, 0, 12, 0, 2.2), [r]).map((p) => p.h)).toEqual([
      2.2, 2.2,
    ]);
    expect(roomsAlongWall(wall('far', 0, 0.5, 6, 0.5), [r])).toEqual([]);
  });

  it('between two rooms the wall reaches the higher ceiling (with the crossing point)', () => {
    const flat = room('f', rect(4, 3), flatCeiling(2.7)); // x ∈ [0,4], z ∈ [0,3]
    const shed = room('s', rect(4, 3, 0, 3), shedCeiling(rect(4, 3, 0, 3), 1.9, 3.9, 0)); // above it
    const shared = wallTopProfile(wall('mid', 0, 3, 4, 3), [flat, shed]);
    // Shed reaches 2.7 at x = 1.6; before that the flat room is higher.
    expect(shared.map((p) => [Number(p.t.toFixed(3)), Number(p.h.toFixed(3))])).toEqual([
      [0, 2.7],
      [1.6, 2.7],
      [4, 3.9],
    ]);
  });

  it('profileAlong drops collinear points', () => {
    expect(profileAlong(flatCeiling(2.4), { x: 0, z: 0 }, { x: 5, z: 0 })).toEqual([
      { t: 0, h: 2.4 },
      { t: 5, h: 2.4 },
    ]);
  });
});
