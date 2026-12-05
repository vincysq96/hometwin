import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  filterAssets,
  parseCatalog,
  polyhavenDimensions,
  relativeSizeError,
  validateMaterialSources,
  validateSources,
  validateStyles,
  type CatalogAsset,
  type CatalogMaterial,
  type MaterialSource,
  type SourceEntry,
  type Style,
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

const materialSources = (
  JSON.parse(readFileSync(join(root, 'materials.sources.json'), 'utf8')) as {
    materials: MaterialSource[];
  }
).materials;
const styles = (JSON.parse(readFileSync(join(root, 'styles.json'), 'utf8')) as { styles: Style[] })
  .styles;
const material = (over: Partial<CatalogMaterial>): CatalogMaterial => ({
  id: 'floor-a',
  name: 'A',
  kind: 'floor',
  color: '#aabbcc',
  license: 'CC0-1.0',
  authors: ['x'],
  ...over,
});
const MATS = [material({}), material({ id: 'wall-a', kind: 'wall' })];
const style = (over: Partial<Style> = {}): Style => ({
  id: 'minimal',
  furniture: ['minimal'],
  floor: { default: 'floor-a', wet: 'floor-a' },
  walls: 'wall-a',
  lighting: {
    sky: '#ffffff',
    ground: '#000000',
    ambient: 1,
    sun: '#ffffff',
    sunIntensity: 1,
    background: '#eeeeee',
  },
  ...over,
});

describe('materials and styles (M4)', () => {
  it('the curated materials and the declarative styles are valid', () => {
    expect(validateMaterialSources(materialSources)).toEqual([]);
    const lockedMaterials = (lock as unknown as { materials: Record<string, unknown> }).materials;
    for (const m of materialSources.filter((x) => x.source === 'polyhaven')) {
      expect(lockedMaterials[m.id], `${m.id} must be locked`).toBeDefined();
    }
    const asCatalog = materialSources.map((m) => ({ id: m.id, kind: m.kind as 'floor' | 'wall' }));
    expect(validateStyles(styles, asCatalog)).toEqual([]);
    expect(styles.length).toBeGreaterThanOrEqual(5); // brief: at least 5 styles
  });

  it('reports bad material sources', () => {
    const bad: MaterialSource[] = [
      { id: 'X', name: '', kind: 'roof', source: 'polyhaven', color: 'red' },
      { id: 'ok-one', name: 'a', kind: 'wall', source: 'paint', color: '#000000' },
      { id: 'ok-one', name: 'b', kind: 'wall', source: 'magic', color: '#000000' },
    ];
    expect(validateMaterialSources(bad)).toEqual([
      'X: invalid id',
      'X: kind must be floor or wall',
      'X: color must be #rrggbb',
      'X: sourceId required',
      'X: name required',
      'ok-one: duplicate id',
      'ok-one: unknown source',
    ]);
  });

  it('reports styles that reference missing or wrong-kind materials and bad lighting', () => {
    expect(validateStyles([style()], MATS)).toEqual([]);
    const problems = validateStyles(
      [
        style({ floor: { default: 'wall-a', wet: 'nope' } }),
        style({
          id: 'gothic' as never,
          furniture: [],
          walls: 'floor-a',
          lighting: { ...style().lighting, sky: 'white', ambient: 9 },
        }),
      ],
      MATS,
    );
    expect(problems).toEqual([
      'minimal: floor.default must be a floor material (got wall-a)',
      'minimal: floor.wet must be a floor material (got nope)',
      'gothic: id must be a catalogue style tag',
      'gothic: furniture must list catalogue style tags',
      'gothic: walls must be a wall material (got floor-a)',
      'gothic: lighting.sky must be #rrggbb',
      'gothic: lighting.ambient in [0, 5]',
    ]);
    expect(validateStyles([style(), style()], MATS)).toContain('minimal: duplicate style');
  });
});

describe('parseCatalog', () => {
  const good = {
    version: 1,
    generatedAt: 'now',
    assets: [asset({})],
    materials: [
      ...MATS,
      material({
        id: 'floor-t',
        texture: 'materials/floor-t.webp',
        tileSize: 2,
        roughnessMap: 'materials/floor-t-rough.webp',
        normalMap: 'materials/floor-t-normal.webp',
      }),
    ],
    styles: [style()],
  };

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
    [{ ...good, styles: undefined }, /no materials or styles/],
    [{ ...good, materials: [material({ id: 'floor-a', color: 'red' })] }, /color/],
    [
      { ...good, materials: [...MATS, material({ id: 'x-1', license: 'GPL' as never })] },
      /licence/,
    ],
    [
      { ...good, materials: [...MATS, material({ id: 'x-1', texture: '../../etc/passwd' })] },
      /texture path/,
    ],
    [
      {
        ...good,
        materials: [
          ...MATS,
          material({
            id: 'x-1',
            texture: 'materials/x-1.webp',
            tileSize: 1,
            normalMap: 'https://evil/n.webp',
          }),
        ],
      },
      /texture path/,
    ],
    [
      {
        ...good,
        materials: [...MATS, material({ id: 'x-1', roughnessMap: 'materials/x-1-rough.webp' })],
      },
      /maps without a texture/,
    ],
    [
      { ...good, materials: [...MATS, material({ id: 'x-1', texture: 'materials/x-1.webp' })] },
      /tileSize/,
    ],
    [{ ...good, styles: [style({ walls: 'missing' })] }, /walls must be a wall material/],
  ])('rejects %#', (data, msg) => {
    expect(() => parseCatalog(data)).toThrow(msg);
  });
});
