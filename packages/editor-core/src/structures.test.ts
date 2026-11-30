import type { Stair } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import { flatCeiling, gableCeiling } from './ceiling';
import { pointInPolygon } from './geometry';
import {
  beamsAcross,
  placeStair,
  ridgeBeam,
  skylightIssues,
  skylightPose,
  stairGeometry,
  stairIssues,
  suggestedSteps,
} from './structures';

const rect = (w: number, d: number) => [
  { x: 0, z: 0 },
  { x: w, z: 0 },
  { x: w, z: d },
  { x: 0, z: d },
];
const id = (n: number) => `b${n}`;
const size = { width: 0.1, height: 0.2 };
const attic = { outline: rect(6, 6), ceiling: gableCeiling(rect(6, 6), 1, 3.4, 0) };

describe('beams', () => {
  it('regular beams under a flat ceiling, half a spacing from the walls', () => {
    const room = { outline: rect(6, 4), ceiling: flatCeiling(2.7) };
    const beams = beamsAcross(room, Math.PI / 2, 1, size, id); // beams run along Z
    expect(beams.map((b) => b.start.x).sort((a, b) => a - b)).toEqual([
      0.5, 1.5, 2.5, 3.5, 4.5, 5.5,
    ]);
    for (const b of beams) {
      expect([b.start.z, b.end.z].sort()).toEqual([0, 4]);
      expect([b.start.y, b.end.y]).toEqual([2.6, 2.6]); // top against the ceiling
    }
    expect(new Set(beams.map((b) => b.id)).size).toBe(beams.length);
  });

  it('rafters under a gable split at the ridge and follow both slopes', () => {
    const rafters = beamsAcross(attic, Math.PI / 2, 1, size, id);
    expect(rafters).toHaveLength(12);
    const first = rafters.filter((b) => b.start.x === 0.5);
    const ys = first.flatMap((b) => [b.start.y, b.end.y]).sort((a, b) => a - b);
    expect(ys).toEqual([0.9, 0.9, 3.3, 3.3]);
  });

  it('ridge beam along the ridge at the ridge height', () => {
    const [ridge, ...rest] = ridgeBeam(attic, { width: 0.16, height: 0.24 }, id);
    expect(rest).toEqual([]);
    expect(ridge?.start).toEqual({ x: 0, y: 3.28, z: 3 });
    expect(ridge?.end).toEqual({ x: 6, y: 3.28, z: 3 });
    expect(ridgeBeam({ outline: rect(3, 3), ceiling: flatCeiling(2.5) }, size, id)).toEqual([]);
  });

  it('concave rooms: no beam crosses the missing corner of an L', () => {
    const L = [
      { x: 0, z: 0 },
      { x: 6, z: 0 },
      { x: 6, z: 3 },
      { x: 3, z: 3 },
      { x: 3, z: 6 },
      { x: 0, z: 6 },
    ];
    const beams = beamsAcross({ outline: L, ceiling: flatCeiling(2.7) }, Math.PI / 2, 1, size, id);
    for (const b of beams.filter((x) => x.start.x > 3))
      expect(Math.max(b.start.z, b.end.z)).toBeLessThanOrEqual(3);
    for (const b of beams.filter((x) => x.start.x < 3))
      expect(Math.max(b.start.z, b.end.z)).toBe(6);
  });
});

describe('skylights', () => {
  it('lie on the slope at their centre', () => {
    const pose = skylightPose(attic.ceiling, { center: { x: 2, z: 1.5 } });
    expect(pose.center.y).toBeCloseTo(2.2);
    expect(pose.tilt).toBeCloseTo(Math.atan(0.8));
    expect(pose.normal.y).toBeLessThan(0);
    expect(pose.riseAngle).toBeCloseTo(Math.PI / 2); // rises towards +Z (the ridge)
    expect(skylightPose(flatCeiling(2.5), { center: { x: 1, z: 1 } }).riseAngle).toBeUndefined();
  });

  it('warns when outside the room or across the ridge', () => {
    const ok = { id: 's', center: { x: 2, z: 1.5 }, width: 0.78, length: 1.18, rotation: 0 };
    expect(skylightIssues(attic, ok)).toEqual([]);
    expect(skylightIssues(attic, { ...ok, center: { x: 2, z: 3 } })).toEqual(['crosses-ridge']);
    expect(skylightIssues(attic, { ...ok, center: { x: 5.9, z: 1.5 } })).toEqual(['outside-room']);
  });
});

const stair = (kind: Stair['kind'], over: Partial<Stair> = {}): Stair => ({
  id: 's',
  kind,
  toFloorId: 'f1',
  origin: { x: 0, z: 0 },
  rotation: 0,
  width: 0.9,
  run: 4,
  steps: 16,
  turn: 'right',
  ...over,
});

describe('stairs', () => {
  it('places a new stair inside a room, turned to fit (L room whose long axis is north-south)', () => {
    // 6 m wide room cut down to 2 m on its east half: a 4.6 m straight flight only fits along z.
    const lRoom = {
      outline: [
        { x: 0, z: 0 },
        { x: 3, z: 0 },
        { x: 3, z: 4 },
        { x: 6, z: 4 },
        { x: 6, z: 6 },
        { x: 0, z: 6 },
      ],
    };
    const spec = {
      kind: 'straight' as const,
      toFloorId: 'f1',
      width: 0.9,
      run: 4.6,
      steps: 17,
      turn: 'right' as const,
    };
    const placed = placeStair([lRoom], spec, 2.95);
    const fp = stairGeometry({ ...spec, id: 's', ...placed }, 2.95).footprint;
    expect(fp.every((p) => pointInPolygon(p, lRoom.outline))).toBe(true);
    expect(Math.abs(Math.sin(placed.rotation))).toBeCloseTo(1); // along z
    // Nothing fits in a tiny room: falls back to its centre.
    expect(placeStair([{ outline: rect(1, 1) }], spec, 2.95)).toEqual({
      origin: { x: 0.5, z: 0.5 },
      rotation: 0,
    });
  });

  it('straight: risers and treads from rise, run and steps; comfortable', () => {
    const g = stairGeometry(stair('straight'), 2.95);
    expect(g.steps).toHaveLength(16);
    expect(g.riser).toBeCloseTo(0.184, 3);
    expect(g.tread).toBe(0.25);
    expect(g.blondel).toBeCloseTo(0.619, 3);
    expect(stairIssues(g, 0.9)).toEqual([]);
    const top = g.steps[g.steps.length - 1];
    expect(top?.size.y).toBeCloseTo(2.95); // last step reaches the upper floor
    expect(g.footprint).toHaveLength(4);
  });

  it('L and U: one landing, the last step reaches the upper floor', () => {
    for (const kind of ['l', 'u'] as const) {
      const g = stairGeometry(stair(kind, { run: 2 }), 2.95);
      expect(g.landings).toHaveLength(1);
      expect(g.steps).toHaveLength(15);
      expect(Math.max(...g.steps.map((s) => s.size.y))).toBeCloseTo(2.95);
    }
    const right = stairGeometry(stair('u', { run: 2 }), 2.95);
    const left = stairGeometry(stair('u', { run: 2, turn: 'left' }), 2.95);
    expect(right.landings[0]?.center.z).toBeCloseTo(-(left.landings[0]?.center.z ?? 0));
  });

  it('spiral: steps around the column within the diameter', () => {
    const g = stairGeometry(stair('spiral', { run: 1.6, steps: 14 }), 2.8);
    expect(g.steps).toHaveLength(14);
    for (const p of g.footprint) expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(0.8 + 0.001); // coordinates are rounded to the millimetre;
  });

  it('flags uncomfortable stairs and suggests a step count', () => {
    const steep = stairGeometry(stair('straight', { steps: 10, run: 1.5 }), 2.95);
    expect(stairIssues(steep, 0.5)).toEqual([
      'riser-too-high',
      'tread-too-short',
      'uncomfortable',
      'too-narrow',
    ]);
    expect(suggestedSteps(2.95)).toBe(17);
    expect(suggestedSteps(0.1)).toBe(2);
  });

  it('follows its origin and rotation', () => {
    const g = stairGeometry(
      stair('straight', { origin: { x: 10, z: 5 }, rotation: Math.PI / 2 }),
      2.95,
    );
    const first = g.steps[0];
    expect(first?.center.x).toBeCloseTo(10);
    expect(first?.center.z).toBeCloseTo(5 + 0.125);
  });
});
