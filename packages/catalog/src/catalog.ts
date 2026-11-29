/** Furniture catalogue types and pure helpers shared by the build pipeline and the web app. */

export const CATEGORIES = [
  'sofa',
  'armchair',
  'chair',
  'stool',
  'dining-table',
  'coffee-table',
  'side-table',
  'desk',
  'bed',
  'nightstand',
  'cabinet',
  'shelf',
  'wall-decor',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const STYLES = [
  'scandinavian',
  'industrial',
  'minimal',
  'classic',
  'japandi',
  'mid-century',
  'modern',
  'rustic',
] as const;
export type StyleTag = (typeof STYLES)[number];

/** Licences accepted in the default catalogue (ADR 0012). */
export const ALLOWED_LICENSES = ['CC0-1.0'] as const;

export interface CatalogAsset {
  id: string;
  name: string;
  category: Category;
  styles: StyleTag[];
  placement: 'floor' | 'wall';
  /** Measured real size in metres: x width, y height, z depth (front faces +Z). */
  dimensions: { x: number; y: number; z: number };
  license: (typeof ALLOWED_LICENSES)[number];
  authors: string[];
  sourceUrl: string;
  files: { lod0: string; lod1: string; thumbnail?: string };
  bytes: { lod0: number; lod1: number };
}

export interface Catalog {
  version: 1;
  generatedAt: string;
  assets: CatalogAsset[];
}

export interface SourceEntry {
  id: string;
  source: 'polyhaven';
  sourceId: string;
  name: string;
  category: string;
  styles: string[];
  placement?: 'floor' | 'wall';
  /** Rotation applied at build time so the asset faces +Z. */
  yawDegrees?: number;
  /** Uniform scale fix for assets exported in the wrong unit. */
  scaleFactor?: number;
}

const ID = /^[a-z0-9][a-z0-9-]{1,63}$/;

/** Validates the curated source list; returns human-readable problems (empty = valid). */
export function validateSources(entries: readonly SourceEntry[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    if (!ID.test(e.id)) problems.push(`${e.id}: invalid id`);
    if (seen.has(e.id)) problems.push(`${e.id}: duplicate id`);
    seen.add(e.id);
    if (!(CATEGORIES as readonly string[]).includes(e.category)) {
      problems.push(`${e.id}: unknown category "${e.category}"`);
    }
    if (e.styles.length === 0) problems.push(`${e.id}: at least one style required`);
    for (const s of e.styles) {
      if (!(STYLES as readonly string[]).includes(s))
        problems.push(`${e.id}: unknown style "${s}"`);
    }
    if (!e.name.trim()) problems.push(`${e.id}: name required`);
    if (e.yawDegrees !== undefined && ![-90, 90, 180].includes(e.yawDegrees)) {
      problems.push(`${e.id}: yawDegrees must be -90, 90 or 180`);
    }
    if (e.scaleFactor !== undefined && !(e.scaleFactor > 0 && e.scaleFactor <= 100)) {
      problems.push(`${e.id}: scaleFactor must be in (0, 100]`);
    }
  }
  return problems;
}

/**
 * Poly Haven publishes dimensions in millimetres in Blender axes (x width, y depth, z height).
 * Returns metres in our glTF axes (x width, y height, z depth).
 */
export function polyhavenDimensions(
  mm: readonly [number, number, number],
): CatalogAsset['dimensions'] {
  const r = (v: number) => Math.round(v) / 1000;
  return { x: r(mm[0]), y: r(mm[2]), z: r(mm[1]) };
}

/** Largest relative difference between two sizes (used to verify measured vs published size). */
export function relativeSizeError(
  a: CatalogAsset['dimensions'],
  b: CatalogAsset['dimensions'],
): number {
  return Math.max(
    ...(['x', 'y', 'z'] as const).map((k) => Math.abs(a[k] - b[k]) / Math.max(b[k], 1e-6)),
  );
}

/** Catalogue search used by the editor's catalogue panel. */
export function filterAssets(
  assets: readonly CatalogAsset[],
  query: { text?: string; category?: Category | ''; style?: StyleTag | '' },
): CatalogAsset[] {
  const text = query.text?.trim().toLowerCase() ?? '';
  return assets.filter(
    (a) =>
      (!query.category || a.category === query.category) &&
      (!query.style || a.styles.includes(query.style)) &&
      (!text || a.name.toLowerCase().includes(text) || a.category.includes(text)),
  );
}

/** Runtime check for catalog.json loaded over the network (never trust it blindly). */
export function parseCatalog(data: unknown): Catalog {
  const fail = (msg: string): never => {
    throw new Error(`Invalid catalog: ${msg}`);
  };
  if (typeof data !== 'object' || data === null) return fail('not an object');
  const c = data as Partial<Catalog>;
  if (c.version !== 1 || !Array.isArray(c.assets)) return fail('wrong version or no assets');
  for (const a of c.assets) {
    if (!ID.test(a.id)) fail(`bad id ${a.id}`);
    if (!(CATEGORIES as readonly string[]).includes(a.category)) fail(`${a.id}: bad category`);
    if (!(ALLOWED_LICENSES as readonly string[]).includes(a.license)) fail(`${a.id}: licence`);
    const d = a.dimensions;
    if (![d.x, d.y, d.z].every((v) => typeof v === 'number' && v > 0 && v < 20)) {
      fail(`${a.id}: dimensions`);
    }
    if (!/^[a-z0-9/_.-]+\.glb$/.test(a.files.lod0) || !/^[a-z0-9/_.-]+\.glb$/.test(a.files.lod1)) {
      fail(`${a.id}: file paths`);
    }
  }
  return c as Catalog;
}
