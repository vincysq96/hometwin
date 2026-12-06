import { describe, expect, it } from 'vitest';
import { polygonArea, signedArea, type P2 } from './geometry';
import {
  buildGraph,
  dominantAngle,
  fromFrame,
  rotate,
  simplifyStroke,
  strokesToSegments,
  toFrame,
  type Seg,
} from './sketch-graph';

const s = (x1: number, z1: number, x2: number, z2: number): Seg => ({
  a: { x: x1, z: z1 },
  b: { x: x2, z: z2 },
});
const OPTS = { tol: 6, gapMax: 60, minArea: 400 };

/** Two rooms side by side, 200×100 and 100×100, sharing the wall at x = 200. */
const twoRooms = [
  s(0, 0, 300, 0),
  s(300, 0, 300, 100),
  s(300, 100, 0, 100),
  s(0, 100, 0, 0),
  s(200, 0, 200, 100),
];

const areas = (faces: P2[][]) => faces.map((f) => Math.round(polygonArea(f))).sort((a, b) => a - b);

describe('sketch graph', () => {
  it('finds the rooms of a clean drawing, counter-clockwise', () => {
    const g = buildGraph(twoRooms, OPTS);
    expect(areas(g.faces)).toEqual([10000, 20000]);
    for (const f of g.faces) expect(signedArea(f)).toBeGreaterThan(0);
    expect(g.gaps).toEqual([]);
    expect(g.frame.rotation).toBeCloseTo(0);
  });

  it('straightens wobbly, rotated strokes that miss or overshoot the corners', () => {
    const wobbly = [
      s(3, -2, 296, 4), // top, slightly slanted, stops short
      s(304, -8, 298, 104), // right, overshoots at the top
      s(301, 99, 4, 103), // bottom
      s(-2, 96, 2, 5), // left, stops short of both corners
      s(201, -3, 198, 97), // inner wall, a little short at the bottom
    ];
    const turned = wobbly.map((g) => ({
      a: rotate(g.a, 0.2, { x: 150, z: 50 }),
      b: rotate(g.b, 0.2, { x: 150, z: 50 }),
    }));
    const g = buildGraph(turned, OPTS);
    expect(g.frame.rotation).toBeCloseTo(0.2, 1);
    const a = areas(g.faces);
    expect(a).toHaveLength(2);
    expect(a[0]).toBeGreaterThan(9000);
    expect(a[0]).toBeLessThan(11000);
    expect(a[1]).toBeGreaterThan(18500);
    expect(a[1]).toBeLessThan(21500);
    // Every room is a rectangle again: four corners, sides on the axes.
    for (const f of g.faces) {
      expect(f).toHaveLength(4);
      for (let i = 0; i < 4; i++) {
        const p = f[i] as P2;
        const q = f[(i + 1) % 4] as P2;
        expect(Math.min(Math.abs(p.x - q.x), Math.abs(p.z - q.z))).toBeLessThan(1e-6);
      }
    }
  });

  it('bridges a break in a wall and remembers it as an opening', () => {
    const withDoor = [
      s(0, 0, 300, 0),
      s(300, 0, 300, 100),
      s(300, 100, 0, 100),
      s(0, 100, 0, 0),
      s(200, 0, 200, 30),
      s(200, 70, 200, 100), // 40-unit door in the inner wall
    ];
    const g = buildGraph(withDoor, OPTS);
    expect(areas(g.faces)).toEqual([10000, 20000]);
    expect(g.gaps).toHaveLength(1);
    expect(g.gaps[0]?.width).toBeCloseTo(40);
    expect(g.gaps[0]?.at.x).toBeCloseTo(200);
    expect(g.gaps[0]?.at.z).toBeCloseTo(50);
  });

  it('drops short scribbles, keeps long free walls, ignores tiny closed loops', () => {
    const g = buildGraph(
      [...twoRooms, s(50, 50, 52, 53), s(100, 20, 100, 70), s(240, 40, 244, 40)],
      OPTS,
    );
    expect(areas(g.faces)).toEqual([10000, 20000]);
    expect(g.loose).toHaveLength(1);
  });

  it('closes corners and T junctions a stroke stops short of', () => {
    // Every wall stops 20 short of the next (a pen lift, under mergeGap); so does the middle one.
    const open = [
      s(0, 0, 280, 0),
      s(300, 20, 300, 100),
      s(300, 120, 20, 120),
      s(0, 100, 0, 20),
      s(150, 20, 150, 100),
    ];
    const g = buildGraph(open, { ...OPTS, extendMax: 30, mergeGap: 25 });
    expect(areas(g.faces)).toEqual([18000, 18000]);
    expect(g.gaps).toHaveLength(0);
    // Without the run-on, nothing closes.
    expect(buildGraph(open, OPTS).faces).toHaveLength(0);
  });

  it('runs a wall on to the next one across a door at its end, and remembers the door', () => {
    const door = [...twoRooms.slice(0, 4), s(200, 0, 200, 50)];
    const g = buildGraph(door, { ...OPTS, extendMax: 20 });
    expect(areas(g.faces)).toEqual([10000, 20000]);
    expect(g.gaps).toHaveLength(1);
    expect(g.gaps[0]?.at.x).toBeCloseTo(200);
    expect(g.gaps[0]?.at.z).toBeCloseTo(75);
  });

  it('merges a pen lift silently, but a wider break is an opening', () => {
    const lifted = [...twoRooms.slice(0, 4), s(200, 0, 200, 45), s(200, 60, 200, 100)];
    expect(buildGraph(lifted, OPTS).gaps).toHaveLength(1);
    expect(buildGraph(lifted, { ...OPTS, mergeGap: 20 }).gaps).toHaveLength(0);
  });

  it('leaves short loose pieces (door swings) where they are', () => {
    const swing = [...twoRooms, s(60, 40, 70, 40)];
    const g = buildGraph(swing, { ...OPTS, extendMax: 200 });
    expect(areas(g.faces)).toEqual([10000, 20000]);
  });

  it('handles L-shaped rooms and diagonal walls', () => {
    const l = [
      s(0, 0, 200, 0),
      s(200, 0, 200, 100),
      s(200, 100, 100, 100),
      s(100, 100, 100, 200),
      s(100, 200, 0, 200),
      s(0, 200, 0, 0),
    ];
    const g = buildGraph(l, OPTS);
    expect(g.faces).toHaveLength(1);
    expect(g.faces[0]).toHaveLength(6);
    expect(polygonArea(g.faces[0] as P2[])).toBeCloseTo(30000);
    const cut = buildGraph(
      [
        s(0, 0, 200, 0),
        s(200, 0, 200, 200),
        s(200, 200, 0, 200),
        s(0, 200, 0, 0),
        s(150, 0, 200, 50),
      ],
      OPTS,
    );
    expect(areas(cut.faces)).toEqual([1250, 38750]);
  });

  it('maps the straightened frame back onto the drawing', () => {
    const f = { rotation: 0.3, center: { x: 10, z: -4 } };
    const p = { x: 123, z: 45 };
    const back = fromFrame(toFrame(p, f), f);
    expect(back.x).toBeCloseTo(p.x);
    expect(back.z).toBeCloseTo(p.z);
    expect(dominantAngle([])).toBe(0);
  });

  it('turns freehand strokes into straight pieces', () => {
    const stroke: P2[] = [];
    for (let i = 0; i <= 50; i++) stroke.push({ x: i * 4, z: Math.sin(i) * 1.5 });
    for (let i = 1; i <= 25; i++) stroke.push({ x: 200 + Math.cos(i) * 1.5, z: i * 4 });
    expect(simplifyStroke(stroke, 5)).toHaveLength(3);
    expect(
      strokesToSegments(
        [
          stroke,
          [
            { x: 0, z: 0 },
            { x: 1, z: 1 },
          ],
        ],
        5,
      ),
    ).toHaveLength(2);
  });
});
