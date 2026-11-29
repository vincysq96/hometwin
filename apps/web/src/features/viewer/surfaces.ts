import type { CatalogMaterial, Style } from '@hometwin/catalog';
import type { HomeScene } from '@hometwin/scene-schema';

/** Lighting and finishes used when a variant has no style (the M1–M3 look). */
export const DEFAULT_LIGHTING: Style['lighting'] = {
  sky: '#ffffff',
  ground: '#b9a98f',
  ambient: 1.1,
  sun: '#ffffff',
  sunIntensity: 1.6,
  background: '#f4efe6',
};
export const DEFAULT_FLOOR_COLOR = '#d8c8ae';
export const DEFAULT_WALL_COLOR = '#fbfaf7';

export interface SurfaceCatalog {
  materials: ReadonlyMap<string, CatalogMaterial>;
  styles: ReadonlyMap<string, Style>;
}

export const EMPTY_SURFACES: SurfaceCatalog = { materials: new Map(), styles: new Map() };

export function surfaceCatalog(
  data: { materials?: readonly CatalogMaterial[]; styles?: readonly Style[] } | undefined,
): SurfaceCatalog {
  return {
    materials: new Map((data?.materials ?? []).map((m) => [m.id, m])),
    styles: new Map((data?.styles ?? []).map((s) => [s.id, s])),
  };
}

export interface ResolvedSurfaces {
  floor: (roomId: string) => CatalogMaterial | undefined;
  wall: (wallId: string) => CatalogMaterial | undefined;
  lighting: Style['lighting'];
  style: Style | undefined;
}

/** Which finish each room floor and wall of a variant has, and the light of its style. Unknown
 *  material ids (e.g. removed from the catalogue) fall back to the default look. */
export function resolveSurfaces(
  variant: HomeScene['variant'],
  catalog: SurfaceCatalog,
): ResolvedSurfaces {
  const floors = new Map<string, CatalogMaterial>();
  const walls = new Map<string, CatalogMaterial>();
  for (const a of variant.materials) {
    const m = catalog.materials.get(a.materialId);
    if (!m) continue;
    if (a.targetKind === 'roomFloor' && m.kind === 'floor') floors.set(a.targetId, m);
    if (a.targetKind === 'wall' && m.kind === 'wall') walls.set(a.targetId, m);
  }
  const style = variant.styleId ? catalog.styles.get(variant.styleId) : undefined;
  return {
    floor: (id) => floors.get(id),
    wall: (id) => walls.get(id),
    lighting: style?.lighting ?? DEFAULT_LIGHTING,
    style,
  };
}

/** UV multipliers so a texture of `tileSize` metres repeats at real scale over `width` × `height`
 *  metres (geometry UVs span 0..1); 1 when the material has no texture. */
export function uvRepeat(
  material: Pick<CatalogMaterial, 'texture' | 'tileSize'> | undefined,
  width: number,
  height: number,
): [number, number] {
  if (!material?.texture || !material.tileSize) return [1, 1];
  return [width / material.tileSize, height / material.tileSize];
}
