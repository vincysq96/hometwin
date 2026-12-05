/** Catalogue types (furniture, surface materials, styles) and pure helpers shared by the build
 *  pipeline and the web app. */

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

/** A floor or wall finish (ADR 0015): a paint colour, or a CC0 texture tinted by nothing. */
export interface CatalogMaterial {
  id: string;
  name: string;
  kind: 'floor' | 'wall';
  /** Paint colour, or the texture's average tint (2D plan, before the texture loads). */
  color: string;
  /** Path relative to the catalogue root, e.g. materials/floor-oak.webp. */
  texture?: string;
  /** Real size of one texture tile in metres. */
  tileSize?: number;
  /** Roughness map (greyscale), same tile as `texture` (M7, ADR 0018). */
  roughnessMap?: string;
  /** Normal map (OpenGL convention), same tile as `texture` (M7, ADR 0018). */
  normalMap?: string;
  license: (typeof ALLOWED_LICENSES)[number];
  authors: string[];
  sourceUrl?: string;
}

/** A declarative interior style (ADR 0015). */
export interface Style {
  id: StyleTag;
  /** Catalogue style tags for furniture, most typical first. */
  furniture: StyleTag[];
  floor: { default: string; wet: string };
  walls: string;
  lighting: {
    sky: string;
    ground: string;
    ambient: number;
    sun: string;
    sunIntensity: number;
    background: string;
  };
}

export interface Catalog {
  version: 1;
  generatedAt: string;
  assets: CatalogAsset[];
  materials: CatalogMaterial[];
  styles: Style[];
}

export interface MaterialSource {
  id: string;
  name: string;
  kind: string;
  /** 'polyhaven' or 'paint' (validated). */
  source: string;
  sourceId?: string;
  color: string;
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
const COLOR = /^#[0-9a-f]{6}$/;
const isTag = (s: unknown): s is StyleTag => (STYLES as readonly unknown[]).includes(s);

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

/** Validates materials.sources.json; returns problems (empty = valid). */
export function validateMaterialSources(entries: readonly MaterialSource[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const m of entries) {
    if (!ID.test(m.id)) problems.push(`${m.id}: invalid id`);
    if (seen.has(m.id)) problems.push(`${m.id}: duplicate id`);
    seen.add(m.id);
    if (m.kind !== 'floor' && m.kind !== 'wall')
      problems.push(`${m.id}: kind must be floor or wall`);
    if (!COLOR.test(m.color)) problems.push(`${m.id}: color must be #rrggbb`);
    if (m.source === 'polyhaven' && !m.sourceId) problems.push(`${m.id}: sourceId required`);
    if (m.source !== 'polyhaven' && m.source !== 'paint') problems.push(`${m.id}: unknown source`);
    if (!m.name.trim()) problems.push(`${m.id}: name required`);
  }
  return problems;
}

/**
 * Validates styles against the materials and style tags: every referenced material must exist and
 * be of the right kind, colours well formed, intensities in a sane range. Returns problems.
 */
export function validateStyles(
  styles: readonly Style[],
  materials: readonly Pick<CatalogMaterial, 'id' | 'kind'>[],
): string[] {
  const problems: string[] = [];
  const kinds = new Map(materials.map((m) => [m.id, m.kind]));
  const seen = new Set<string>();
  const need = (styleId: string, ref: unknown, kind: 'floor' | 'wall', what: string) => {
    if (typeof ref !== 'string' || kinds.get(ref) !== kind) {
      problems.push(`${styleId}: ${what} must be a ${kind} material (got ${String(ref)})`);
    }
  };
  for (const st of styles) {
    const id = String((st as { id?: unknown }).id);
    if (!isTag(st.id)) problems.push(`${id}: id must be a catalogue style tag`);
    if (seen.has(id)) problems.push(`${id}: duplicate style`);
    seen.add(id);
    if (!Array.isArray(st.furniture) || st.furniture.length === 0 || !st.furniture.every(isTag)) {
      problems.push(`${id}: furniture must list catalogue style tags`);
    }
    const floor = st.floor as Partial<Style['floor']> | undefined; // untrusted input
    need(id, floor?.default, 'floor', 'floor.default');
    need(id, floor?.wet, 'floor', 'floor.wet');
    need(id, st.walls, 'wall', 'walls');
    const l = st.lighting as Partial<Style['lighting']> | undefined;
    for (const c of ['sky', 'ground', 'sun', 'background'] as const) {
      if (!COLOR.test(String(l?.[c]))) problems.push(`${id}: lighting.${c} must be #rrggbb`);
    }
    for (const n of ['ambient', 'sunIntensity'] as const) {
      const v = l?.[n];
      if (typeof v !== 'number' || !(v >= 0 && v <= 5))
        problems.push(`${id}: lighting.${n} in [0, 5]`);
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
  if (!Array.isArray(c.materials) || !Array.isArray(c.styles))
    return fail('no materials or styles');
  for (const m of c.materials) {
    const kind: string = m.kind; // untrusted network data
    if (!ID.test(m.id) || (kind !== 'floor' && kind !== 'wall')) fail(`material ${m.id}`);
    if (!COLOR.test(m.color)) fail(`material ${m.id}: color`);
    if (!(ALLOWED_LICENSES as readonly string[]).includes(m.license)) fail(`${m.id}: licence`);
    for (const path of [m.texture, m.roughnessMap, m.normalMap]) {
      if (path !== undefined && !/^materials\/[a-z0-9-]+\.webp$/.test(path)) {
        fail(`material ${m.id}: texture path`);
      }
    }
    if ((m.roughnessMap !== undefined || m.normalMap !== undefined) && m.texture === undefined) {
      fail(`material ${m.id}: maps without a texture`);
    }
    if (
      m.texture !== undefined &&
      !(typeof m.tileSize === 'number' && m.tileSize > 0.05 && m.tileSize < 50)
    ) {
      fail(`material ${m.id}: tileSize`);
    }
  }
  const problems = validateStyles(c.styles, c.materials);
  if (problems.length) fail(problems.join('; '));
  return c as Catalog;
}
