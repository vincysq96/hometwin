import type { Floor, Opening, Wall } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import {
  CAP_THICKNESS,
  clipBelow,
  cutPrisms,
  FRAME,
  guessQuality,
  openingParts,
  qualitySettings,
  wallCaps,
  wallFootings,
} from './modern3d';

const wall: Wall = {
  id: 'w',
  start: { x: 0, z: 0 },
  end: { x: 4, z: 0 },
  height: 2.7,
  thickness: 0.2,
};
const rect = (u0: number, u1: number, v0: number, v1: number): [number, number][] => [
  [u0, v0],
  [u1, v0],
  [u1, v1],
  [u0, v1],
];

describe('dollhouse cut', () => {
  it('clips a wall piece at the cut height', () => {
    expect(clipBelow(rect(0, 4, 0, 2.7), 1.2)).toEqual([
      [0, 0],
      [4, 0],
      [4, 1.2],
      [0, 1.2],
    ]);
  });

  it('clips a gable peak into a flat top and keeps lower pieces whole', () => {
    const gable: [number, number][] = [
      [0, 0],
      [4, 0],
      [4, 1],
      [2, 3],
      [0, 1],
    ];
    const cut = clipBelow(gable, 2);
    expect(Math.max(...cut.map(([, v]) => v))).toBeCloseTo(2);
    expect(cut).toContainEqual([1, 2]);
    expect(cut).toContainEqual([3, 2]);
    expect(clipBelow(rect(0, 1, 0, 0.9), 1.2)).toEqual(rect(0, 1, 0, 0.9));
  });

  it('drops pieces entirely above the cut (the part above a window)', () => {
    const prisms = [
      { key: 'below', outline: rect(1, 2, 0, 0.9) },
      { key: 'above', outline: rect(1, 2, 2.3, 2.7) },
    ];
    expect(cutPrisms(prisms, 1.2).map((p) => p.key)).toEqual(['below']);
    expect(cutPrisms(prisms, undefined)).toHaveLength(2);
  });

  it('caps every top edge, flat or sloped, and nothing else', () => {
    const flat = wallCaps({ key: 'a', outline: rect(0, 4, 0, 1.2) });
    expect(flat).toHaveLength(1);
    expect(flat[0]).toMatchObject({ length: 4, angle: 0 });
    expect(flat[0]?.center[1]).toBeCloseTo(1.2 + CAP_THICKNESS / 2);

    const slope = wallCaps({
      key: 'b',
      outline: [
        [0, 0],
        [4, 0],
        [4, 3],
        [0, 1],
      ],
    });
    expect(slope).toHaveLength(1);
    expect(slope[0]?.length).toBeCloseTo(Math.hypot(4, 2));
    expect(slope[0]?.angle).toBeCloseTo(Math.atan2(2, 4));
    // Same outline walked clockwise: same caps.
    const cw = wallCaps({ key: 'c', outline: [...rect(0, 4, 0, 1.2)].reverse() });
    expect(cw).toHaveLength(1);
    expect(cw[0]?.length).toBe(4);
  });
});

describe('slab', () => {
  it('puts a footing under every wall, top flush with the floor', () => {
    const floor = { id: 'f', elevation: 3, walls: [wall] } as unknown as Floor;
    const [f] = wallFootings(floor, 0.25);
    expect(f?.position[1]).toBeCloseTo(3 - 0.125);
    expect(f?.size).toEqual([4.2, 0.25, 0.2]);
    expect(f?.position[0]).toBe(2);
  });
});

describe('openings', () => {
  const window: Opening = {
    id: 'o',
    wallId: 'w',
    kind: 'window',
    offset: 1,
    width: 1.2,
    height: 1.4,
    sillHeight: 0.9,
  };

  it('gives a window four frame sides, a mullion, glass and a sill', () => {
    const p = openingParts(wall, window);
    expect(p.frame).toHaveLength(5);
    expect(p.glass).toHaveLength(1);
    expect(p.sill).toHaveLength(1);
    expect(p.leaf).toHaveLength(0);
    expect(p.glass[0]?.size[0]).toBeCloseTo(1.2 - 2 * FRAME.face);
  });

  it('gives a door a frame without a sill and a closed leaf', () => {
    const p = openingParts(wall, {
      ...window,
      kind: 'door',
      sillHeight: 0,
      height: 2.1,
      width: 0.8,
    });
    expect(p.frame).toHaveLength(3);
    expect(p.leaf).toHaveLength(1);
    expect(p.sill).toHaveLength(0);
    expect(p.glass).toHaveLength(0);
  });

  it('cuts frames and glass at the dollhouse cut', () => {
    const p = openingParts(wall, window, 1.2);
    for (const b of [...p.frame, ...p.glass]) {
      expect(b.position[1] + b.size[1] / 2).toBeLessThanOrEqual(1.2 + 1e-9);
    }
    expect(p.frame.some((b) => b.key === 'o-t')).toBe(false); // the head is above the cut
  });
});

describe('quality', () => {
  it('maps levels to settings', () => {
    expect(qualitySettings('fast')).toMatchObject({ shadows: false, ambientOcclusion: false });
    expect(qualitySettings('balanced')).toMatchObject({ shadows: true, shadowMapSize: 2048 });
    expect(qualitySettings('high').shadowMapSize).toBe(4096);
  });

  it('guesses a level from the GPU', () => {
    expect(guessQuality('ANGLE (Google, SwiftShader)', 16384)).toBe('fast');
    expect(guessQuality('ANGLE (Intel, Iris(R) Xe Graphics)', 16384)).toBe('balanced');
    expect(guessQuality('ANGLE (NVIDIA GeForce RTX 4070)', 32768)).toBe('high');
    expect(guessQuality(undefined, 4096)).toBe('fast');
  });
});
