/**
 * Scores the sketch interpretation on the synthetic dataset (M8, ADR 0020).
 *
 * Inputs come from `apps/worker/datasets/sketches/generate.py --read`: per sketch, the ground
 * truth in metres and the worker's classic reading in sheet pixels. The proposal and the truth
 * live in different frames (a photographed sheet is flattened, not measured), so the proposal is
 * first aligned to the truth by its bounding box; the "one typed measurement" is simulated by
 * answering the scale question with the true length of the asked wall under that alignment.
 *
 * Run: SKETCH_SPLIT=dev pnpm --filter @hometwin/editor-core run eval:sketch
 * Writes `apps/worker/datasets/sketches/out/<split>/report.json`.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { distance, pointInPolygon, type P2 } from '../src/geometry';
import { answerSketch, interpretSketch, sketchRoomArea, type SketchProposal } from '../src/sketch';
import type { Seg } from '../src/sketch-graph';

const SPLIT = process.env['SKETCH_SPLIT'] ?? 'dev';
const DIR = resolve(__dirname, '../../../apps/worker/datasets/sketches/out', SPLIT);

interface Truth {
  rooms: { name: string; outline: [number, number][] }[];
  doors: [number, number][];
  width: number;
  depth: number;
  photo: boolean;
  labelled_dimension: boolean;
}

interface Reading {
  segments: [number, number, number, number][];
  paperFound: boolean;
}

export interface SketchScore {
  name: string;
  photo: boolean;
  paperFound: boolean;
  truthRooms: number;
  proposedRooms: number;
  roomRecall: number;
  roomPrecision: number;
  cornerError: number | null;
  doorRecall: number | null;
  openingPrecision: number | null;
  areaError: number;
  areaErrorBefore: number;
  questions: number;
}

const bbox = (pts: readonly P2[]) => ({
  minX: Math.min(...pts.map((p) => p.x)),
  minZ: Math.min(...pts.map((p) => p.z)),
  maxX: Math.max(...pts.map((p) => p.x)),
  maxZ: Math.max(...pts.map((p) => p.z)),
});

function polyArea(poly: readonly P2[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as P2;
    const b = poly[(i + 1) % poly.length] as P2;
    s += a.x * b.z - b.x * a.z;
  }
  return Math.abs(s) / 2;
}

/** Intersection over union of two polygons, sampled on a 5 cm grid. */
function iou(a: readonly P2[], b: readonly P2[]): number {
  const box = bbox([...a, ...b]);
  const step = 0.05;
  let both = 0;
  let either = 0;
  for (let x = box.minX + step / 2; x < box.maxX; x += step) {
    for (let z = box.minZ + step / 2; z < box.maxZ; z += step) {
      const inA = pointInPolygon({ x, z }, a);
      const inB = pointInPolygon({ x, z }, b);
      if (inA && inB) both++;
      if (inA || inB) either++;
    }
  }
  return either ? both / either : 0;
}

export function score(name: string, truth: Truth, reading: Reading): SketchScore {
  const segments: Seg[] = reading.segments.map(([x1, y1, x2, y2]) => ({
    a: { x: x1, z: y1 },
    b: { x: x2, z: y2 },
  }));
  const p0 = interpretSketch({ segments });
  const truthRooms = truth.rooms.map((r) => r.outline.map(([x, z]) => ({ x, z })));
  const truthArea = truthRooms.reduce((s, r) => s + polyArea(r), 0);
  const empty: SketchScore = {
    name,
    photo: truth.photo,
    paperFound: reading.paperFound,
    truthRooms: truthRooms.length,
    proposedRooms: 0,
    roomRecall: 0,
    roomPrecision: 0,
    cornerError: null,
    doorRecall: truth.doors.length ? 0 : null,
    openingPrecision: null,
    areaError: 1,
    areaErrorBefore: 1,
    questions: p0.questions.length,
  };
  if (!p0.rooms.length) return empty;

  // Align the proposal to the truth by bounding boxes (uniform scale).
  const pb = bbox(p0.rooms.flatMap((r) => r.outline));
  const tb = bbox(truthRooms.flat());
  const k =
    ((tb.maxX - tb.minX) / (pb.maxX - pb.minX || 1) +
      (tb.maxZ - tb.minZ) / (pb.maxZ - pb.minZ || 1)) /
    2;
  const map = (q: P2): P2 => ({
    x: tb.minX + (q.x - pb.minX) * k,
    z: tb.minZ + (q.z - pb.minZ) * k,
  });

  // The user types the true length of the wall the scale question points at.
  const areaOf = (p: SketchProposal) => p.rooms.reduce((s, r) => s + sketchRoomArea(p, r), 0);
  const areaErrorBefore = Math.abs(areaOf(p0) - truthArea) / truthArea;
  const asked = p0.questions.find((q) => q.kind === 'scale');
  const wall = asked && p0.walls.find((w) => w.id === asked.wallId);
  const p = wall
    ? answerSketch(p0, { kind: 'scale', wallId: wall.id, metres: distance(wall.a, wall.b) * k })
    : p0;

  const proposed = p.rooms.map((r) => r.outline.map(map));
  const used = new Set<number>();
  const corner: number[] = [];
  let matched = 0;
  for (const t of truthRooms) {
    let best = -1;
    let bestIou = 0.6;
    proposed.forEach((q, i) => {
      if (used.has(i)) return;
      const v = iou(t, q);
      if (v >= bestIou) {
        bestIou = v;
        best = i;
      }
    });
    if (best < 0) continue;
    used.add(best);
    matched++;
    const q = proposed[best] as P2[];
    for (const c of t) corner.push(Math.min(...q.map((v) => distance(c, v))));
  }
  const openings = p.openings.map((o) => map(o.pos));
  const near = (a: P2, b: P2) => distance(a, b) <= 0.6;
  const doors = truth.doors.map(([x, z]) => ({ x, z }));
  return {
    ...empty,
    proposedRooms: proposed.length,
    roomRecall: matched / truthRooms.length,
    roomPrecision: matched / proposed.length,
    cornerError: corner.length ? corner.reduce((s, v) => s + v, 0) / corner.length : null,
    doorRecall: doors.length
      ? doors.filter((d) => openings.some((o) => near(d, o))).length / doors.length
      : null,
    openingPrecision: openings.length
      ? openings.filter((o) => doors.some((d) => near(d, o))).length / openings.length
      : null,
    areaError: Math.abs(areaOf(p) - truthArea) / truthArea,
    areaErrorBefore,
  };
}

const mean = (v: number[]) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN);
const median = (v: number[]) => {
  if (!v.length) return NaN;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
};
const values = (rows: SketchScore[], key: keyof SketchScore) =>
  rows.map((r) => r[key]).filter((v): v is number => typeof v === 'number');

export function summarise(rows: SketchScore[]) {
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    sketches: rows.length,
    photos: rows.filter((r) => r.photo).length,
    roomRecall: round(mean(values(rows, 'roomRecall'))),
    roomPrecision: round(mean(values(rows, 'roomPrecision'))),
    cornerErrorMedian: round(median(values(rows, 'cornerError'))),
    doorRecall: round(mean(values(rows, 'doorRecall'))),
    openingPrecision: round(mean(values(rows, 'openingPrecision'))),
    areaErrorMedian: round(median(values(rows, 'areaError'))),
    areaErrorBeforeMedian: round(median(values(rows, 'areaErrorBefore'))),
    questionsMedian: median(values(rows, 'questions')),
    allRoomsExact: rows.filter((r) => r.roomRecall === 1 && r.roomPrecision === 1).length,
  };
}

it(`scores the ${SPLIT} split`, () => {
  expect(existsSync(join(DIR, 'index.json')), `generate the ${SPLIT} split first`).toBe(true);
  const names = JSON.parse(readFileSync(join(DIR, 'index.json'), 'utf8')) as string[];
  const rows = names.map((n) =>
    score(
      n,
      JSON.parse(readFileSync(join(DIR, `${n}.json`), 'utf8')) as Truth,
      JSON.parse(readFileSync(join(DIR, `${n}.reading.json`), 'utf8')) as Reading,
    ),
  );
  const summary = {
    all: summarise(rows),
    clean: summarise(rows.filter((r) => !r.photo)),
    photos: summarise(rows.filter((r) => r.photo)),
  };
  writeFileSync(join(DIR, 'report.json'), JSON.stringify({ split: SPLIT, summary, rows }, null, 1));
  expect(rows.length).toBe(names.length);
});
