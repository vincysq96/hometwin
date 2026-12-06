import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  assetName,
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
import { validateParams } from './procedural/index.ts';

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
  it('the source list is valid, parametric parameters included', () => {
    expect(validateSources(sources, validateParams)).toEqual([]);
    expect(sources.length).toBeGreaterThanOrEqual(28 + 80);
  });

  it('every piece has an Italian name and unique names in both languages', () => {
    for (const s of sources) expect(s.names?.it, s.id).toBeTruthy();
    expect(new Set(sources.map((s) => s.name)).size).toBe(sources.length);
    expect(new Set(sources.map((s) => s.names?.it)).size).toBe(sources.length);
  });

  it('every downloaded source is locked, CC0, pinned by SHA-256 over HTTPS, with authors', () => {
    for (const s of sources.filter((x) => x.source === 'polyhaven')) {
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
      // M9: every room of a home.
      'kitchen',
      'appliance',
      'sanitary',
      'basin',
      'shower',
      'bathtub',
      'wardrobe',
      'dresser',
      'entryway',
      'media',
      'rug',
      'lamp',
      'plant',
      'radiator',
    ]) {
      expect(categories).toContain(c);
    }
  });

  it('has every piece the product owner asked for (M9)', () => {
    const ids = new Set(sources.map((s) => s.id));
    for (const id of [
      'kitchen-base-60-white', // kitchen units
      'kitchen-oven-column-60-oak', // unit with oven
      'fridge-combi-white', // fridge
      'sofa-3-seat-grey',
      'cabinet-painted-wood', // wooden cabinet
      'coffee-table-gallinera', // low table
      'washer-white',
      'kitchen-sink-120-white', // kitchen sink
      'basin-pedestal', // bathroom basin
      'toilet',
      'shower-corner-90',
      'bathtub-corner-140',
      'desk-120-white',
      'chair-kitchen-oak',
      'chair-gaming',
      'bed-double-oak',
      'table-kitchen-120-white',
    ])
      expect(ids, id).toContain(id);
  });

  it('kitchen units come in four finishes for each type, wall units hang at 1.45 m', () => {
    const kitchen = sources.filter((s) => s.generator === 'kitchen');
    const groups = new Map<string, number>();
    for (const s of kitchen) groups.set(s.group ?? '', (groups.get(s.group ?? '') ?? 0) + 1);
    for (const [g, n] of groups) expect(n, g).toBe(4);
    for (const s of kitchen.filter((x) => x.placement === 'wall')) expect(s.elevation).toBe(1.45);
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
    [
      {
        id: ok.id,
        name: ok.name,
        category: ok.category,
        styles: ok.styles,
        source: 'polyhaven' as const,
      },
      /sourceId required/,
    ],
    [{ ...ok, source: 'sketchfab' as 'polyhaven' }, /unknown source "sketchfab"/],
    [{ ...ok, elevation: 4 }, /elevation/],
    [{ ...ok, group: 'Bad Group' }, /invalid group/],
    [{ ...ok, names: { it: ' ' } }, /empty Italian name/],
    [
      {
        id: ok.id,
        name: ok.name,
        category: ok.category,
        styles: ok.styles,
        source: 'procedural' as const,
      },
      /generator required/,
    ],
  ])('rejects %j', (entry, msg) => {
    expect(validateSources([entry]).join()).toMatch(msg);
  });

  it('checks procedural parameters with the given checker', () => {
    const piece: SourceEntry = {
      id: 'base-60',
      source: 'procedural',
      generator: 'kitchen',
      params: { kind: 'base', finish: 'gold', width: 0.6, height: 0.9, depth: 0.62 },
      name: 'Base',
      category: 'kitchen',
      styles: ['modern'],
    };
    expect(validateSources([piece])).toEqual([]);
    expect(validateSources([piece], validateParams).join()).toMatch(/base-60: finish must be/);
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

  it('finds pieces by their Italian name too', () => {
    const it = [asset({ names: { it: 'Divano in pelle' } }), asset({ id: 'x-b', name: 'Lamp' })];
    expect(filterAssets(it, { text: 'divano' }).map((a) => a.id)).toEqual(['sofa-a']);
  });
});

describe('assetName', () => {
  it('uses the Italian name in Italian, English otherwise', () => {
    const a = asset({ names: { it: 'Divano in pelle' } });
    expect(assetName(a, 'it')).toBe('Divano in pelle');
    expect(assetName(a, 'it-IT')).toBe('Divano in pelle');
    expect(assetName(a, 'en')).toBe('Leather sofa');
    expect(assetName(asset({}), 'it')).toBe('Leather sofa');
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
    const wall = asset({
      placement: 'wall',
      elevation: 1.45,
      group: 'kitchen-wall-60',
      names: { it: 'Pensile' },
    });
    expect(parseCatalog({ ...good, assets: [wall] }).assets[0]?.elevation).toBe(1.45);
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
    [{ ...good, assets: [asset({ elevation: 9 })] }, /elevation/],
    [{ ...good, assets: [asset({ elevation: '1' as never })] }, /elevation/],
    [{ ...good, assets: [asset({ group: '<script>' })] }, /group/],
    [{ ...good, assets: [asset({ names: { it: 3 as never } })] }, /names/],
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
