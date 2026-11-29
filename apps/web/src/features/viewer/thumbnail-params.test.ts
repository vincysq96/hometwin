import { describe, expect, it } from 'vitest';
import { thumbnailParams } from './thumbnail-params';

describe('thumbnailParams', () => {
  it('accepts catalogue LOD0 paths with a size', () => {
    expect(thumbnailParams(new URLSearchParams('file=sofa-a/lod0.glb&size=2.1'))).toEqual({
      file: 'sofa-a/lod0.glb',
      size: 2.1,
    });
    expect(thumbnailParams(new URLSearchParams('file=sofa-a/lod0.glb'))?.size).toBe(1);
  });

  it.each([
    'file=../secret.glb',
    'file=https://evil/x.glb',
    'file=a/lod1.glb',
    'file=a/lod0.glb&size=0',
    'file=a/lod0.glb&size=abc',
    'file=a/lod0.glb&size=99',
    '',
  ])('rejects %s', (q) => {
    expect(thumbnailParams(new URLSearchParams(q))).toBeUndefined();
  });
});
