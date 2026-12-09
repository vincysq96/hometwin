import type { FurnitureItem } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import { findCollisions } from './collision';
import { fitsOnTop, restingHeight, supportTop } from './stacking';

const piece = (
  id: string,
  x: number,
  z: number,
  size: [number, number, number],
  y = 0,
  rotationY = 0,
): FurnitureItem =>
  ({
    id,
    assetId: id,
    floorId: 'f0',
    position: { x, y, z },
    rotationY,
    scale: { x: 1, y: 1, z: 1 },
    dimensions: { x: size[0], y: size[1], z: size[2] },
    provenance: { source: 'manual' },
  });

const nightstand = piece('nightstand', 1, 1, [0.5, 0.55, 0.4]);
const tvUnit = piece('tv-unit', 3, 0.3, [1.8, 0.45, 0.42]);
const table = piece('table', 5, 2, [1.6, 0.75, 0.9]);
const rug = piece('rug', 5, 2, [2, 0.012, 3]);
const wardrobe = piece('wardrobe', 7, 0.3, [1.5, 2.2, 0.6]);
const others = [nightstand, tvUnit, table, rug, wardrobe];

describe('pieces on furniture (M10)', () => {
  it('puts a table lamp on the nightstand and a television on the TV unit', () => {
    expect(supportTop(piece('lamp', 1.05, 1.02, [0.3, 0.5, 0.3]), others)).toBe(0.55);
    expect(supportTop(piece('tv', 3, 0.3, [1.23, 0.75, 0.2]), others)).toBe(0.45);
    expect(supportTop(piece('lamp', 5.3, 2.1, [0.3, 0.5, 0.3]), others)).toBe(0.75);
  });

  it('stands on the floor off the furniture, on rugs, beside wardrobes', () => {
    expect(supportTop(piece('lamp', 2, 2, [0.3, 0.5, 0.3]), others)).toBeUndefined();
    // Too tall to be a surface (a wardrobe), and a lamp hanging half over the edge.
    expect(supportTop(piece('lamp', 7, 0.3, [0.3, 0.5, 0.3]), others)).toBeUndefined();
    expect(supportTop(piece('lamp', 1.3, 1, [0.3, 0.5, 0.3]), others)).toBeUndefined();
    // A rug is never a support.
    expect(supportTop(piece('chair', 5, 2.6, [0.45, 0.9, 0.5]), [rug])).toBeUndefined();
  });

  it('never stacks a piece on a smaller one or on one already resting on something', () => {
    expect(supportTop(piece('desk', 1, 1, [0.5, 0.75, 0.4]), [nightstand])).toBeUndefined();
    const lamp = piece('lamp', 1, 1, [0.3, 0.5, 0.3], 0.55);
    expect(supportTop(piece('vase', 1, 1, [0.1, 0.2, 0.1]), [lamp])).toBeUndefined();
    expect(supportTop(lamp, [lamp])).toBeUndefined();
  });

  it('follows the base piece rotation', () => {
    const turned = piece('bench', 0, 0, [1.2, 0.45, 0.4], 0, Math.PI / 2);
    // Turned 90°: the bench runs along z, so a box 0.5 m along z is on it, 0.5 m along x is not.
    expect(fitsOnTop(piece('box', 0, 0.5, [0.2, 0.2, 0.2]), turned)).toBe(true);
    expect(fitsOnTop(piece('box', 0.5, 0, [0.2, 0.2, 0.2]), turned)).toBe(false);
  });

  it('keeps wall pieces at their mounting height', () => {
    expect(restingHeight(piece('wall-unit', 1, 1, [0.6, 0.7, 0.35]), others, 1.45)).toBe(1.45);
    expect(restingHeight(piece('lamp', 1, 1, [0.3, 0.5, 0.3]), others, 0)).toBe(0.55);
    expect(restingHeight(piece('lamp', 9, 9, [0.3, 0.5, 0.3]), others, 0)).toBe(0);
  });

  it('a piece resting on another does not collide with it', () => {
    const lamp = piece('lamp', 1, 1, [0.3, 0.5, 0.3], 0.55);
    const scene = {
      geometry: { floors: [{ id: 'f0', walls: [], rooms: [], openings: [] }] },
      variant: { furniture: [nightstand, lamp] },
    } as never;
    expect(findCollisions(scene)).toEqual([]);
  });
});
