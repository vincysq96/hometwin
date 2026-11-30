import { parseScene } from '@hometwin/scene-schema';
import sample from '@hometwin/scene-schema/fixtures/valid/three-rooms.json';
import { describe, expect, it } from 'vitest';
import { floorBounds, roomShapePoints, wallBoxes } from './walls';

// The shared fixture is v1: parse it like stored data (migrated to v2 on read).
const parsed = parseScene(sample);
if (!parsed.ok) throw new Error('fixture invalid');
const scene = parsed.value;

describe('wallBoxes', () => {
  const boxes = wallBoxes(scene.geometry);

  it('creates one box per wall', () => {
    expect(boxes).toHaveLength(8);
  });

  it('places an X-aligned wall at its midpoint with no rotation', () => {
    const south = boxes.find((b) => b.id === 'w-south');
    expect(south?.position).toEqual([4, 1.35, 0]);
    expect(south?.rotationY).toBeCloseTo(0);
    expect(south?.size).toEqual([8, 2.7, 0.25]);
  });

  it('rotates a +Z wall so that its local X axis points to +Z (three.js yaw convention)', () => {
    const east = boxes.find((b) => b.id === 'w-east');
    expect(east).toBeDefined();
    const yaw = east?.rotationY ?? 0;
    // Local +X after a yaw rotation is (cos, 0, -sin).
    expect(Math.cos(yaw)).toBeCloseTo(0);
    expect(-Math.sin(yaw)).toBeCloseTo(1);
  });

  it('returns nothing for a missing floor', () => {
    expect(wallBoxes(scene.geometry, 5)).toEqual([]);
  });
});

describe('floorBounds', () => {
  it('centres on the walls', () => {
    const { center, radius } = floorBounds(scene.geometry);
    expect(center).toEqual([4, 0, 3.75]);
    expect(radius).toBeCloseTo(Math.hypot(8, 7.5) / 2);
  });

  it('has a default for empty floors', () => {
    expect(floorBounds(scene.geometry, 3).radius).toBe(5);
  });
});

it('roomShapePoints flips z for the floor rotation', () => {
  expect(roomShapePoints([{ x: 1, z: 2 }])).toEqual([[1, -2]]);
});
