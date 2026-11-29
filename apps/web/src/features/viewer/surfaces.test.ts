import type { CatalogMaterial, Style } from '@hometwin/catalog';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LIGHTING, resolveSurfaces, surfaceCatalog, uvRepeat } from './surfaces';

const mat = (id: string, kind: 'floor' | 'wall', extra: Partial<CatalogMaterial> = {}) =>
  ({
    id,
    name: id,
    kind,
    color: '#123456',
    license: 'CC0-1.0',
    authors: [],
    ...extra,
  }) as CatalogMaterial;
const style = { id: 'minimal', lighting: { ...DEFAULT_LIGHTING, background: '#ffffff' } } as Style;
const catalog = surfaceCatalog({
  materials: [
    mat('oak', 'floor', { texture: 'materials/oak.webp', tileSize: 2 }),
    mat('white', 'wall'),
  ],
  styles: [style],
});

describe('resolveSurfaces', () => {
  it('maps assignments to materials of the right kind and picks the style lighting', () => {
    const s = resolveSurfaces(
      {
        schemaVersion: 1,
        styleId: 'minimal',
        furniture: [],
        materials: [
          { targetKind: 'roomFloor', targetId: 'r1', materialId: 'oak' },
          { targetKind: 'wall', targetId: 'w1', materialId: 'white' },
          { targetKind: 'wall', targetId: 'w2', materialId: 'oak' }, // floor material on a wall: ignored
          { targetKind: 'roomFloor', targetId: 'r2', materialId: 'gone' }, // unknown: ignored
        ],
      },
      catalog,
    );
    expect(s.floor('r1')?.id).toBe('oak');
    expect(s.wall('w1')?.id).toBe('white');
    expect(s.wall('w2')).toBeUndefined();
    expect(s.floor('r2')).toBeUndefined();
    expect(s.lighting.background).toBe('#ffffff');
    expect(s.style?.id).toBe('minimal');
  });

  it('falls back to the default look without a style', () => {
    const s = resolveSurfaces({ schemaVersion: 1, furniture: [], materials: [] }, catalog);
    expect(s.lighting).toBe(DEFAULT_LIGHTING);
    expect(s.style).toBeUndefined();
    expect(surfaceCatalog(undefined).materials.size).toBe(0);
  });
});

describe('uvRepeat', () => {
  it('repeats textures at real scale and leaves plain colours alone', () => {
    expect(uvRepeat(catalog.materials.get('oak'), 5, 3)).toEqual([2.5, 1.5]);
    expect(uvRepeat(catalog.materials.get('white'), 5, 3)).toEqual([1, 1]);
    expect(uvRepeat(undefined, 5, 3)).toEqual([1, 1]);
  });
});
