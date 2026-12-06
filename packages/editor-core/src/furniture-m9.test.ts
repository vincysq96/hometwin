import { validateScene, type FurnitureItem, type HomeScene } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import { findCollisions, stacksWith, verticalExtent } from './collision';
import { FRENCH_WINDOW, isFrenchWindow } from './commands';
import { createHistory, execute } from './history';
import { counterIds } from './ids';
import { roomsFromParsed } from './room-builder';
import { composeScene, emptyGeometry, emptyVariant } from './scene';
import { snapToNeighbour } from './snap';
import { applyStyle, planStyle, styleReplacement, type StyleAsset } from './styles';
import { parseRoomsText } from './text-parser';

const piece = (
  id: string,
  x: number,
  z: number,
  size: { x: number; y: number; z: number },
  y = 0,
  rotationY = 0,
): FurnitureItem => ({
  id,
  assetId: id,
  floorId: 'f',
  position: { x, y, z },
  rotationY,
  scale: { x: 1, y: 1, z: 1 },
  dimensions: size,
});

const sceneWith = (furniture: FurnitureItem[]): HomeScene => ({
  schemaVersion: 2,
  geometry: {
    schemaVersion: 2,
    floors: [{ id: 'f', name: 'F', level: 0, elevation: 0, rooms: [], walls: [], openings: [] }],
  },
  variant: { schemaVersion: 2, furniture, materials: [] },
});

const BASE = { x: 0.6, y: 0.9, z: 0.62 };
const WALL_UNIT = { x: 0.6, y: 0.72, z: 0.35 };

describe('collisions in height (M9)', () => {
  it('measures the vertical extent with the scale', () => {
    const p = { ...piece('a', 0, 0, BASE, 1.45), scale: { x: 1, y: 2, z: 1 } };
    expect(verticalExtent(p)).toEqual({ bottom: 1.45, top: 1.45 + 1.8 });
  });

  it('a wall unit above a base unit, and a hood above a hob, do not collide', () => {
    const base = piece('base', 0, 0, BASE);
    const wall = piece('wall', 0, -0.13, WALL_UNIT, 1.45);
    expect(stacksWith(base, wall)).toBe(true);
    const hob = piece('hob', 2, 0, { x: 0.6, y: 0.9045, z: 0.62 });
    const hood = piece('hood', 2, -0.06, { x: 0.6, y: 0.9, z: 0.5 }, 1.55);
    expect(findCollisions(sceneWith([base, wall, hob, hood]))).toEqual([]);
  });

  it('pieces touching in height are fine; overlapping in height and plan collide', () => {
    const base = piece('base', 0, 0, BASE);
    expect(stacksWith(base, piece('top', 0, 0, BASE, 0.9))).toBe(true);
    const low = piece('low', 0, 0, WALL_UNIT, 0.5);
    expect(stacksWith(base, low)).toBe(false);
    expect(findCollisions(sceneWith([base, low]))).toEqual([
      { a: 'base', b: 'low', kind: 'furniture' },
    ]);
  });

  it('a rug never collides with furniture standing on it', () => {
    const rug = piece('rug', 0, 0, { x: 2, y: 0.012, z: 3 });
    const table = piece('table', 0, 0, { x: 1.2, y: 0.75, z: 0.8 });
    const sofa = piece('sofa', 0, 1.2, { x: 2.2, y: 0.85, z: 0.95 });
    expect(findCollisions(sceneWith([rug, table, sofa]))).toEqual([]);
    // Two kitchen units overlapping on the floor still do.
    const a = piece('a', 0, 0, BASE);
    const b = piece('b', 0.3, 0, BASE);
    expect(findCollisions(sceneWith([a, b]))).toHaveLength(1);
  });
});

describe('snapToNeighbour: kitchen runs (M9)', () => {
  const base = piece('base', 0, 0, BASE);

  it('slides a unit along the wall until its side touches the neighbour', () => {
    const moved = piece('next', 0.65, 0, BASE);
    expect(snapToNeighbour(moved, [base, moved])).toEqual({ x: 0.6, z: 0 });
    const left = piece('left', -0.55, 0, BASE);
    expect(snapToNeighbour(left, [base])).toEqual({ x: -0.6, z: 0 });
  });

  it('works along a rotated wall', () => {
    const yaw = Math.PI / 2; // front facing +X, run along Z
    const a = piece('a', 0, 0, BASE, 0, yaw);
    const b = piece('b', 0, -0.68, BASE, 0, yaw);
    const p = snapToNeighbour(b, [a]);
    expect(p?.x).toBeCloseTo(0, 6);
    expect(p?.z).toBeCloseTo(-0.6, 6);
  });

  it('ignores far pieces, other yaws and pieces not on the same back line', () => {
    expect(snapToNeighbour(piece('far', 1, 0, BASE), [base])).toBeUndefined();
    expect(snapToNeighbour(piece('turned', 0.65, 0, BASE, 0, Math.PI), [base])).toBeUndefined();
    expect(snapToNeighbour(piece('ahead', 0.65, 0.5, BASE), [base])).toBeUndefined();
  });

  it('picks the closest of two neighbours, and lines up units of different depth by the back', () => {
    const right = piece('right', 1.25, 0, BASE);
    const between = piece('between', 0.62, 0, BASE);
    expect(snapToNeighbour(between, [base, right])).toEqual({ x: 0.6, z: 0 });
    const tall = piece('tall', -0.66, 0, { x: 0.6, y: 2.16, z: 0.62 });
    expect(snapToNeighbour(tall, [base])).toEqual({ x: -0.6, z: 0 });
  });
});

const unit = (id: string, group: string, styles: string[], it: string): StyleAsset => ({
  id,
  name: id,
  names: { it },
  category: 'kitchen',
  group,
  styles,
  dimensions: BASE,
});

describe('style swaps keep the piece type (M9)', () => {
  const assets: StyleAsset[] = [
    unit('base-60-white', 'kitchen-base-60', ['minimal'], 'Base 60, bianco'),
    unit('base-60-oak', 'kitchen-base-60', ['japandi'], 'Base 60, rovere'),
    unit('drawers-60-oak', 'kitchen-drawers-60', ['japandi'], 'Cassettiera 60, rovere'),
    unit('dishwasher-60-oak', 'kitchen-dishwasher-60', ['japandi'], 'Lavastoviglie, rovere'),
    unit('wall-60-white', 'kitchen-wall-60', ['minimal'], 'Pensile 60, bianco'),
  ];

  it('a white base unit becomes the oak base unit of the same size', () => {
    const current = assets[0] as StyleAsset;
    expect(styleReplacement(current, BASE, { furniture: ['japandi'] }, assets)?.id).toBe(
      'base-60-oak',
    );
  });

  it('keeps a piece when no piece of its type is in the style', () => {
    const wall = assets[4] as StyleAsset;
    expect(styleReplacement(wall, WALL_UNIT, { furniture: ['japandi'] }, assets)).toBeUndefined();
  });

  it('without groups, the category decides (Poly Haven pieces)', () => {
    const a: StyleAsset = {
      id: 'a',
      name: 'A',
      category: 'sofa',
      styles: ['classic'],
      dimensions: BASE,
    };
    const b: StyleAsset = {
      id: 'b',
      name: 'B',
      category: 'sofa',
      styles: ['modern'],
      dimensions: BASE,
    };
    expect(styleReplacement(a, BASE, { furniture: ['modern'] }, [a, b])?.id).toBe('b');
  });

  it('an Italian label that was the old name becomes the new Italian name', () => {
    const item = { ...piece('k1', 0, 0, BASE), assetId: 'base-60-white', label: 'Base 60, bianco' };
    const scene = sceneWith([item]);
    const style = {
      id: 'japandi',
      furniture: ['japandi'],
      floor: { default: 'f', wet: 'f' },
      walls: 'w',
    };
    const plan = planStyle(scene, style, assets, true);
    expect(plan.swaps).toEqual([{ itemId: 'k1', from: 'base-60-white', to: 'base-60-oak' }]);
    const next = applyStyle(plan, assets).run(scene, { ids: counterIds() });
    expect(next.variant.furniture[0]?.label).toBe('Base 60, rovere');
    const typed = sceneWith([{ ...item, label: 'Sotto la finestra' }]);
    expect(
      applyStyle(plan, assets).run(typed, { ids: counterIds() }).variant.furniture[0]?.label,
    ).toBe('Sotto la finestra');
  });
});

describe('French window (M9)', () => {
  it('is a window down to the floor', () => {
    expect(isFrenchWindow({ kind: 'window', sillHeight: 0 })).toBe(true);
    expect(isFrenchWindow({ kind: 'window', sillHeight: 0.9 })).toBe(false);
    expect(isFrenchWindow({ kind: 'door', sillHeight: 0 })).toBe(false);
    expect(FRENCH_WINDOW.sillHeight).toBe(0);
  });

  it('"portafinestra" in a description becomes a French window, sill 0 and 2.2 m tall', () => {
    const { rooms } = parseRoomsText('soggiorno 5x4, portafinestra a sud, finestra a nord');
    expect(rooms[0]?.openings).toEqual([
      { kind: 'window', french: true, side: 'south' },
      { kind: 'window', side: 'north' },
    ]);
    const start = createHistory(composeScene(emptyGeometry('f0'), emptyVariant()));
    const r = execute(start, roomsFromParsed(rooms, 'f0'), { ids: counterIds() });
    expect(r.ok).toBe(true);
    expect(validateScene(r.history.present).ok).toBe(true);
    const openings = r.history.present.geometry.floors[0].openings;
    const french = openings.find((o) => o.sillHeight === 0);
    expect(french).toMatchObject({ kind: 'window', width: 1.2, height: 2.2 });
    expect(openings.find((o) => o.sillHeight === 0.9)).toMatchObject({ kind: 'window' });
  });
});
