import { validateScene } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import { distance, polygonArea, type P2 } from './geometry';
import { counterIds } from './ids';
import { composeScene, emptyGeometry, emptyVariant } from './scene';
import {
  answerSketch,
  interpretSketch,
  readLabel,
  sketchCommand,
  sketchRoomArea,
  sketchSize,
  type ModelReading,
  type SketchProposal,
} from './sketch';
import type { Seg } from './sketch-graph';

const s = (x1: number, z1: number, x2: number, z2: number): Seg => ({
  a: { x: x1, z: z1 },
  b: { x: x2, z: z2 },
});
const p = (x: number, z: number): P2 => ({ x, z });

/** 6 m × 4 m flat drawn at 50 px/m: living 4×4 on the left, kitchen 2×2 and bath 2×2 on the
 *  right; a door break in the wall between living and kitchen. */
const flat: Seg[] = [
  s(0, 0, 300, 0),
  s(300, 0, 300, 200),
  s(300, 200, 0, 200),
  s(0, 200, 0, 0),
  s(200, 0, 200, 40),
  s(200, 80, 200, 200), // door 40 px = 0.8 m
  s(200, 100, 300, 100),
];

function build(proposal: SketchProposal) {
  const scene = composeScene(emptyGeometry(), emptyVariant());
  return sketchCommand(proposal, { floorId: 'floor-0' }).run(scene, { ids: counterIds('s') });
}

describe('labels', () => {
  it.each([
    ['4,20', { kind: 'length', metres: 4.2 }],
    ['4.2 m', { kind: 'length', metres: 4.2 }],
    ['420', { kind: 'length', metres: 4.2 }],
    ['420 cm', { kind: 'length', metres: 4.2 }],
    ['3 metri', { kind: 'length', metres: 3 }],
    ['4x3', { kind: 'size', a: 4, b: 3 }],
    ['400 × 320 cm', { kind: 'size', a: 4, b: 3.2 }],
    ['12 mq', { kind: 'area' }],
    ['14 m²', { kind: 'area' }],
    ['Cucina', { kind: 'name', text: 'Cucina' }],
    ['0,1', { kind: 'name', text: '0,1' }],
  ])('%s', (text, meaning) => {
    expect(readLabel(text)).toEqual(meaning);
  });
});

describe('interpreting a drawing', () => {
  it('finds rooms, names them from the labels and reads the scale', () => {
    const r = interpretSketch({
      segments: flat,
      labels: [
        { text: 'Soggiorno', at: p(100, 100) },
        { text: 'cucina', at: p(250, 50) },
        { text: 'Bagno', at: p(250, 150) },
        { text: '6,00', at: p(150, -15) }, // along the top wall
      ],
    });
    expect(r.rooms.map((x) => [x.name, x.type]).sort()).toEqual([
      ['Bagno', 'bathroom'],
      ['Soggiorno', 'living'],
      ['cucina', 'kitchen'],
    ]);
    // "6,00" is written outside, along the whole top facade (300 px), not one room's side.
    expect(r.scale).toEqual({ metresPerUnit: 0.02, source: 'label' });
    expect(r.questions.filter((q) => q.kind === 'room-name')).toEqual([]);
    expect(r.questions.filter((q) => q.kind === 'opening')).toHaveLength(1);
  });

  it('takes the scale from a room size written inside it', () => {
    const r = interpretSketch({
      segments: flat,
      labels: [{ text: '4 x 4', at: p(100, 120) }],
    });
    expect(r.scale).toEqual({ metresPerUnit: 0.02, source: 'label' });
    expect(sketchSize(r)).toEqual({ width: 6, depth: 4 });
    const living = r.rooms.find((x) => polygonArea(x.outline) > 30000);
    expect(living && sketchRoomArea(r, living)).toBe(16);
    expect(r.questions.some((q) => q.kind === 'scale')).toBe(false);
  });

  it('asks for the scale when nothing says it, and for the names', () => {
    const r = interpretSketch({ segments: flat });
    expect(r.scale.source).toBe('assumed');
    const q = r.questions[0];
    expect(q?.kind).toBe('scale');
    expect(r.questions.filter((x) => x.kind === 'room-name')).toHaveLength(3);
    // The longest outside wall is the one to measure.
    const wall = r.walls.find((w) => q?.kind === 'scale' && w.id === q.wallId);
    expect(wall?.exterior).toBe(true);
    expect(wall && distance(wall.a, wall.b)).toBe(200);
    const answered = answerSketch(r, { kind: 'scale', wallId: wall?.id ?? '', metres: 4 });
    expect(answered.scale).toEqual({ metresPerUnit: 0.02, source: 'user' });
    expect(answered.questions.some((x) => x.kind === 'scale')).toBe(false);
    // Placeholders for the unnamed rooms, in English or in the caller's words.
    expect(r.rooms.map((x) => x.name).sort()).toEqual(['Room 1', 'Room 2', 'Room 3']);
    const it_ = interpretSketch({ segments: flat }, { unnamed: (n) => `Stanza ${String(n)}` });
    expect(it_.rooms.map((x) => x.name).sort()).toEqual(['Stanza 1', 'Stanza 2', 'Stanza 3']);
  });

  it('keeps one wall per side shared by two rooms, outside walls thick', () => {
    const r = interpretSketch({ segments: flat });
    const exterior = r.walls.filter((w) => w.exterior);
    const interior = r.walls.filter((w) => !w.exterior);
    // Outside: top and bottom split at x=200, right split at z=100, left whole.
    expect(exterior).toHaveLength(7);
    // Inside: living|kitchen, living|bath, kitchen|bath.
    expect(interior).toHaveLength(3);
  });

  it('turns a break in a line into a door the user confirms, or removes it', () => {
    const r = interpretSketch({ segments: flat, labels: [{ text: '4x4', at: p(100, 100) }] });
    const door = r.openings[0];
    expect(door?.kind).toBe('door');
    expect(door?.confirmed).toBe(false);
    expect(door?.width).toBeCloseTo(40);
    const id = door?.id ?? '';
    const asPassage = answerSketch(r, { kind: 'opening', openingId: id, value: 'passage' });
    expect(asPassage.openings[0]).toMatchObject({ kind: 'passage', confirmed: true });
    expect(asPassage.questions.some((q) => q.kind === 'opening')).toBe(false);
    const none = answerSketch(r, { kind: 'opening', openingId: id, value: 'none' });
    expect(none.openings).toEqual([]);
  });

  it('names a room from an answer and learns its type', () => {
    const r = interpretSketch({ segments: flat });
    const q = r.questions.find((x) => x.kind === 'room-name');
    const roomId = q?.kind === 'room-name' ? q.roomId : '';
    const named = answerSketch(r, { kind: 'room-name', roomId, name: '  Camera da letto ' });
    expect(named.rooms.find((x) => x.id === roomId)).toMatchObject({
      name: 'Camera da letto',
      type: 'bedroom',
      named: true,
    });
    expect(answerSketch(r, { kind: 'room-name', roomId, name: '   ' })).toBe(r);
  });

  it('reports a drawing without rooms', () => {
    const r = interpretSketch({ segments: [s(0, 0, 100, 0)] });
    expect(r.rooms).toEqual([]);
    expect(r.warnings).toContain('no-rooms');
    const scene = composeScene(emptyGeometry(), emptyVariant());
    expect(() =>
      sketchCommand(r, { floorId: 'floor-0' }).run(scene, { ids: counterIds() }),
    ).toThrow(/no rooms/);
  });
});

describe('with a vision model reading', () => {
  const model: ModelReading = {
    rooms: [
      { name: 'Living room', outline: [p(2, 1), p(199, 2), p(198, 199), p(1, 198)] },
      // A room the lines do not close (a balcony drawn with one stroke missing).
      { name: 'Balcony', outline: [p(300, 0), p(380, 0), p(380, 100), p(300, 100)] },
    ],
    dimensions: [{ metres: 6, a: p(0, -10), b: p(300, -10) }],
    openings: [
      { kind: 'door', at: p(200, 60) },
      { kind: 'window', at: p(100, 200) },
    ],
  };

  it('names matching rooms, adds the ones only it saw, reads scale and openings', () => {
    const r = interpretSketch({ segments: flat, model });
    expect(r.scale).toEqual({ metresPerUnit: 0.02, source: 'model' });
    const living = r.rooms.find((x) => x.name === 'Living room');
    expect(living).toMatchObject({ source: 'lines', type: 'living', named: true });
    expect(living?.confidence).toBeGreaterThan(0.8);
    const balcony = r.rooms.find((x) => x.name === 'Balcony');
    expect(balcony).toMatchObject({ source: 'model', type: 'balcony' });
    expect(r.warnings).toContain('model-only-rooms');
    expect(r.questions).toContainEqual({ kind: 'room-check', roomId: balcony?.id });
    // The door break is confirmed by the model; the window is new.
    expect(r.openings.map((o) => [o.kind, o.confirmed, o.source]).sort()).toEqual([
      ['door', true, 'gap'],
      ['window', true, 'model'],
    ]);
    expect(r.questions.some((q) => q.kind === 'opening')).toBe(false);
  });

  it('drops a room the user rejects and keeps the openings in place', () => {
    const r = interpretSketch({ segments: flat, model });
    const balcony = r.rooms.find((x) => x.name === 'Balcony');
    const dropped = answerSketch(r, { kind: 'room-check', roomId: balcony?.id ?? '', keep: false });
    expect(dropped.rooms.some((x) => x.name === 'Balcony')).toBe(false);
    expect(dropped.openings).toHaveLength(2);
    for (const o of dropped.openings)
      expect(dropped.walls.some((w) => w.id === o.wallId)).toBe(true);
    // The wall the balcony shared is outside again.
    const right = dropped.walls.filter((w) => w.a.x === 300 && w.b.x === 300);
    expect(right.length).toBeGreaterThan(0);
    for (const w of right) expect(w.exterior).toBe(true);
    const kept = answerSketch(r, { kind: 'room-check', roomId: balcony?.id ?? '', keep: true });
    expect(kept.rooms).toHaveLength(r.rooms.length);
    expect(kept.questions.some((q) => q.kind === 'room-check')).toBe(false);
  });

  it('flags measurements that disagree and asks', () => {
    const r = interpretSketch({
      segments: flat,
      model: {
        ...model,
        dimensions: [...model.dimensions, { metres: 9, a: p(0, 210), b: p(300, 210) }],
      },
    });
    expect(r.warnings).toContain('scale-disagrees');
    expect(r.questions.some((q) => q.kind === 'scale')).toBe(true);
  });
});

describe('building the plan', () => {
  it('creates valid rooms, shared walls and openings in metres', () => {
    let r = interpretSketch({
      segments: flat,
      labels: [
        { text: '4x4', at: p(100, 120) },
        { text: 'Soggiorno', at: p(100, 60) },
        { text: 'Cucina', at: p(250, 50) },
        { text: 'Bagno', at: p(250, 150) },
      ],
    });
    const door = r.openings[0];
    r = answerSketch(r, { kind: 'opening', openingId: door?.id ?? '', value: 'door' });
    const scene = build(r);
    expect(validateScene(scene).ok).toBe(true);
    const floor = scene.geometry.floors[0];
    expect(floor.rooms.map((x) => x.name).sort()).toEqual(['Bagno', 'Cucina', 'Soggiorno']);
    expect(floor.rooms.every((x) => x.provenance?.source === 'ai' && x.provenance.reviewed)).toBe(
      true,
    );
    expect(floor.walls).toHaveLength(10);
    expect(floor.walls.filter((w) => w.thickness === 0.3)).toHaveLength(7);
    const opening = floor.openings[0];
    expect(opening).toMatchObject({ kind: 'door', width: 0.8, offset: 0.8, sillHeight: 0 });
    const wall = floor.walls.find((w) => w.id === opening?.wallId);
    expect(wall && [wall.start.x, wall.end.x]).toEqual([4, 4]);
    const living = floor.rooms.find((x) => x.name === 'Soggiorno');
    expect(living && polygonArea(living.outline)).toBeCloseTo(16);
  });
});
