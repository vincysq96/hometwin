import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  filterAssets,
  parseCatalog,
  polyhavenDimensions,
  relativeSizeError,
  validateSources,
  type CatalogAsset,
  type SourceEntry,
} from './catalog';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sources = (
  JSON.parse(readFileSync(join(root, 'catalog.sources.json'), 'utf8')) as { assets: SourceEntry[] }
).assets;
const lock = JSON.parse(readFileSync(join(root, 'catalog.lock.json'), 'utf8')) as {
  assets: Record<
    string,
    { license: string; files: { url: string; sha256: string }[]; authors: string[] }
  >;
};

describe('curated sources and lockfile', () => {
  it('the source list is valid', () => {
    expect(validateSources(sources)).toEqual([]);
    expect(sources.length).toBeGreaterThanOrEqual(20);
  });

  it('every source is locked, CC0, pinned by SHA-256 over HTTPS, with authors', () => {
    for (const s of sources) {
      const l = lock.assets[s.id];
      expect(l, s.id).toBeDefined();
      expect(l?.license).toBe('CC0-1.0');
      expect(l?.authors.length).toBeGreaterThan(0);
      for (const f of l?.files ?? []) {
        expect(f.url).toMatch(/^https:\/\/dl\.polyhaven\.org\//);
        expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
      }
    }
  });

  it('covers every category needed for a furnished home', () => {
    const categories = new Set(sources.map((s) => s.category));
    for (const c of [
      'sofa',
      'chair',
      'dining-table',
      'bed',
      'nightstand',
      'shelf',
      'coffee-table',
    ]) {
      expect(categories).toContain(c);
    }
  });
});

describe('validateSources', () => {
  const ok: SourceEntry = {
    id: 'chair-a',
    source: 'polyhaven',
    sourceId: 'x',
    name: 'Chair',
    category: 'chair',
    styles: ['modern'],
  };

  it.each([
    [{ ...ok, id: 'Bad Id' }, /invalid id/],
    [{ ...ok, category: 'throne' }, /unknown category/],
    [{ ...ok, styles: [] }, /at least one style/],
    [{ ...ok, styles: ['baroque'] }, /unknown style/],
    [{ ...ok, name: ' ' }, /name required/],
    [{ ...ok, yawDegrees: 45 }, /yawDegrees/],
    [{ ...ok, scaleFactor: 0 }, /scaleFactor/],
  ])('rejects %j', (entry, msg) => {
    expect(validateSources([entry]).join()).toMatch(msg);
  });

  it('rejects duplicates', () => {
    expect(validateSources([ok, ok])).toEqual(['chair-a: duplicate id']);
  });
});

describe('dimensions', () => {
  it('converts Poly Haven mm (Blender axes) to metres in glTF axes', () => {
    expect(polyhavenDimensions([1200, 600, 390])).toEqual({ x: 1.2, y: 0.39, z: 0.6 });
  });

  it('relative error is the worst axis', () => {
    expect(relativeSizeError({ x: 1, y: 1.05, z: 1 }, { x: 1, y: 1, z: 1 })).toBeCloseTo(0.05);
  });
});

const asset = (o: Partial<CatalogAsset>): CatalogAsset => ({
  id: 'sofa-a',
  name: 'Leather sofa',
  category: 'sofa',
  styles: ['modern'],
  placement: 'floor',
  dimensions: { x: 2, y: 0.8, z: 0.9 },
  license: 'CC0-1.0',
  authors: ['A'],
  sourceUrl: 'https://polyhaven.com/a/x',
  files: { lod0: 'sofa-a/lod0.glb', lod1: 'sofa-a/lod1.glb' },
  bytes: { lod0: 1, lod1: 1 },
  ...o,
});

describe('filterAssets', () => {
  const all = [
    asset({}),
    asset({ id: 'chair-b', name: 'Oak chair', category: 'chair', styles: ['scandinavian'] }),
  ];

  it('filters by text, category and style', () => {
    expect(filterAssets(all, {}).length).toBe(2);
    expect(filterAssets(all, { text: 'oak' }).map((a) => a.id)).toEqual(['chair-b']);
    expect(filterAssets(all, { text: 'SOFA' }).map((a) => a.id)).toEqual(['sofa-a']);
    expect(filterAssets(all, { category: 'chair' }).map((a) => a.id)).toEqual(['chair-b']);
    expect(filterAssets(all, { style: 'modern' }).map((a) => a.id)).toEqual(['sofa-a']);
    expect(filterAssets(all, { category: '', style: '' }).length).toBe(2);
  });
});

describe('parseCatalog', () => {
  const good = { version: 1, generatedAt: 'now', assets: [asset({})] };

  it('accepts a well-formed catalog', () => {
    expect(parseCatalog(good).assets).toHaveLength(1);
  });

  it.each([
    [null, /not an object/],
    [{ version: 2, assets: [] }, /version/],
    [{ ...good, assets: [asset({ id: '../x' })] }, /bad id/],
    [{ ...good, assets: [asset({ category: 'throne' as never })] }, /category/],
    [{ ...good, assets: [asset({ license: 'CC-BY-NC' as never })] }, /licence/],
    [{ ...good, assets: [asset({ dimensions: { x: 0, y: 1, z: 1 } })] }, /dimensions/],
    [
      { ...good, assets: [asset({ files: { lod0: 'https://evil/x.glb', lod1: 'a.glb' } })] },
      /file paths/,
    ],
  ])('rejects %#', (data, msg) => {
    expect(() => parseCatalog(data)).toThrow(msg);
  });
});
