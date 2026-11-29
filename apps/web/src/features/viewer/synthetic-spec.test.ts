import { describe, expect, it } from 'vitest';
import { parseSyntheticSpec } from './synthetic-spec';

const valid = {
  seed: 7,
  width: 768,
  height: 1024,
  room: { w: 4, d: 3.5, h: 2.7 },
  camera: { position: [0, 1.5, 0], yaw: 0.5, pitch: -0.05, roll: 0, fovY: 95 },
  furniture: [{ assetId: 'sofa-3', position: [1, 0, 1], rotationY: 1.57 }],
};

describe('parseSyntheticSpec', () => {
  it('accepts a well-formed spec', () => {
    expect(parseSyntheticSpec(valid)).toEqual(valid);
  });

  it.each([
    ['not an object', null],
    ['incomplete', { ...valid, camera: undefined }],
    ['out of range', { ...valid, room: { ...valid.room, h: 50 } }],
    ['bad vector', { ...valid, camera: { ...valid.camera, position: [0, 1] } }],
    ['bad asset id', { ...valid, furniture: [{ ...valid.furniture[0], assetId: '../x' }] }],
    ['NaN', { ...valid, width: Number.NaN }],
  ])('rejects %s', (_label, raw) => {
    expect(() => parseSyntheticSpec(raw)).toThrow();
  });

  it('caps the furniture list', () => {
    const many = { ...valid, furniture: Array.from({ length: 80 }, () => valid.furniture[0]) };
    expect(parseSyntheticSpec(many).furniture).toHaveLength(50);
  });
});
