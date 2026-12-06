import type { HomeScene, MaterialAssignment, RoomType } from '@hometwin/scene-schema';
import type { Command } from './commands';

/** Rooms that get the style's "wet" floor (tiles, stone, concrete). */
export const WET_ROOM_TYPES: readonly RoomType[] = ['kitchen', 'bathroom', 'laundry'];

/** The parts of a catalogue style (ADR 0015) the editor needs. */
export interface StyleSpec {
  id: string;
  /** Catalogue style tags, most typical first. */
  furniture: readonly string[];
  floor: { default: string; wet: string };
  walls: string;
}

export interface StyleAsset {
  id: string;
  name: string;
  category: string;
  styles: readonly string[];
  placement?: 'floor' | 'wall';
  /** Pieces of the same type in different finishes (M9); defaults to the category. */
  group?: string;
  names?: { it?: string };
  dimensions: { x: number; y: number; z: number };
}

const groupOf = (a: Pick<StyleAsset, 'group' | 'category'>) => a.group ?? a.category;

export interface StyleSwap {
  itemId: string;
  from: string;
  to: string;
}

export interface StylePlan {
  styleId: string;
  materials: MaterialAssignment[];
  floors: number;
  walls: number;
  swaps: StyleSwap[];
  /** Pieces kept as they are: already in the style, locked, or no model of that category fits. */
  kept: number;
}

const sizeCost = (a: StyleAsset['dimensions'], b: StyleAsset['dimensions']) =>
  Math.abs(Math.log(a.x / b.x)) + 0.5 * Math.abs(Math.log(a.y / b.y));

/**
 * Best replacement for a piece: same category, type (group: a base unit stays a base unit, a
 * gaming chair never becomes a dining chair) and placement, carrying one of the style's tags;
 * the earlier the tag in the style's list the better, then the closest width and height.
 */
export function styleReplacement<A extends StyleAsset>(
  current: StyleAsset,
  size: StyleAsset['dimensions'],
  style: Pick<StyleSpec, 'furniture'>,
  assets: readonly A[],
): A | undefined {
  const rank = (a: A) => {
    const i = style.furniture.findIndex((t) => a.styles.includes(t));
    return i < 0 ? Infinity : i;
  };
  return assets
    .filter(
      (a) =>
        a.category === current.category &&
        groupOf(a) === groupOf(current) &&
        (a.placement ?? 'floor') === (current.placement ?? 'floor') &&
        rank(a) < Infinity,
    )
    .sort(
      (x, y) =>
        rank(x) - rank(y) ||
        sizeCost(x.dimensions, size) - sizeCost(y.dimensions, size) ||
        x.id.localeCompare(y.id),
    )[0];
}

/**
 * What applying a style would change (pure): floor and wall finishes for every room and wall,
 * and, when `swapFurniture` is set, catalogue models swapped for ones in the style. Positions,
 * rotations and room membership never change; locked pieces and pieces already in the style stay.
 */
export function planStyle(
  scene: HomeScene,
  style: StyleSpec,
  assets: readonly StyleAsset[],
  swapFurniture: boolean,
): StylePlan {
  const kept: MaterialAssignment[] = scene.variant.materials.filter(
    (m) => m.targetKind === 'roomCeiling',
  );
  const materials: MaterialAssignment[] = [...kept];
  let floors = 0;
  let walls = 0;
  for (const floor of scene.geometry.floors) {
    for (const room of floor.rooms) {
      floors += 1;
      materials.push({
        targetKind: 'roomFloor',
        targetId: room.id,
        materialId: WET_ROOM_TYPES.includes(room.type) ? style.floor.wet : style.floor.default,
      });
    }
    for (const wall of floor.walls) {
      walls += 1;
      materials.push({ targetKind: 'wall', targetId: wall.id, materialId: style.walls });
    }
  }
  const byId = new Map(assets.map((a) => [a.id, a]));
  const swaps: StyleSwap[] = [];
  for (const item of scene.variant.furniture) {
    const current = byId.get(item.assetId);
    if (!swapFurniture || item.locked || !current) continue;
    if (style.furniture.some((t) => current.styles.includes(t))) continue;
    const next = styleReplacement(current, item.dimensions, style, assets);
    if (next) swaps.push({ itemId: item.id, from: item.assetId, to: next.id });
  }
  return {
    styleId: style.id,
    materials,
    floors,
    walls,
    swaps,
    kept: scene.variant.furniture.length - swaps.length,
  };
}

/** One undoable command applying a plan (see planStyle). */
export function applyStyle(plan: StylePlan, assets: readonly StyleAsset[]): Command {
  const byId = new Map(assets.map((a) => [a.id, a]));
  const swaps = new Map(plan.swaps.map((s) => [s.itemId, s]));
  return {
    label: `Apply style ${plan.styleId}`,
    run(scene) {
      return {
        ...scene,
        variant: {
          ...scene.variant,
          styleId: plan.styleId,
          materials: plan.materials,
          furniture: scene.variant.furniture.map((item) => {
            const swap = swaps.get(item.id);
            const from = swap && byId.get(swap.from);
            const to = swap && byId.get(swap.to);
            if (!to) return item;
            // Keep a label the user typed; a label equal to the old model's name follows the
            // model, in the same language.
            const label =
              item.label === undefined || item.label === from?.name
                ? to.name
                : from?.names?.it !== undefined && item.label === from.names.it
                  ? (to.names?.it ?? to.name)
                  : item.label;
            return { ...item, assetId: to.id, dimensions: { ...to.dimensions }, label };
          }),
        },
      };
    },
  };
}
