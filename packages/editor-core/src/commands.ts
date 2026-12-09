import type {
  Floor,
  FurnitureItem,
  HomeScene,
  Opening,
  Room,
  RoomType,
  Wall,
} from '@hometwin/scene-schema';
import { applyPreset, flatCeiling } from './ceiling';
import { mm, normalizeAngle, rectangle, roundP, type P2 } from './geometry';
import type { IdGenerator } from './ids';
import { fitOpening } from './openings';

/**
 * A user action. Commands are pure: they return a new scene and never mutate their input.
 * Undo is implemented by the history with snapshots (scenes are immutable values with structural
 * sharing), so commands need no hand-written inverse (ADR 0009).
 */
export interface Command {
  label: string;
  /** Consecutive commands with the same key (e.g. one drag gesture) form one undo step. */
  mergeKey?: string;
  run(scene: HomeScene, ctx: CommandContext): HomeScene;
}

export interface CommandContext {
  ids: IdGenerator;
}

export class CommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CommandError';
  }
}

// ---------------------------------------------------------------- helpers

/** Applies `fn` to one floor (throws on an unknown id). Shared by the geometry command modules. */
export function mapFloor(scene: HomeScene, floorId: string, fn: (f: Floor) => Floor): HomeScene {
  if (!scene.geometry.floors.some((f) => f.id === floorId)) {
    throw new CommandError(`Unknown floor "${floorId}"`);
  }
  const floors = scene.geometry.floors.map((f) =>
    f.id === floorId ? fn(f) : f,
  ) as HomeScene['geometry']['floors'];
  return { ...scene, geometry: { ...scene.geometry, floors } };
}

function floorOfWall(scene: HomeScene, wallId: string): Floor {
  const floor = scene.geometry.floors.find((f) => f.walls.some((w) => w.id === wallId));
  if (!floor) throw new CommandError(`Unknown wall "${wallId}"`);
  return floor;
}

function mapFurniture(
  scene: HomeScene,
  id: string,
  fn: (f: FurnitureItem) => FurnitureItem,
): HomeScene {
  if (!scene.variant.furniture.some((f) => f.id === id))
    throw new CommandError(`Unknown furniture "${id}"`);
  return {
    ...scene,
    variant: {
      ...scene.variant,
      furniture: scene.variant.furniture.map((f) => (f.id === id ? fn(f) : f)),
    },
  };
}

const manual = { source: 'manual' as const };

// ---------------------------------------------------------------- geometry commands

export interface RoomRectSpec {
  floorId: string;
  name: string;
  type: RoomType;
  origin: P2;
  width: number;
  depth: number;
  height: number;
  wallThickness?: number;
  /** 'ai' = proposed by the photo pipeline and confirmed by the user (with its confidence). */
  source?: 'manual' | 'text' | 'ai';
  confidence?: number;
}

/** Adds a rectangular room with its four walls; returns the ids it created via `created`. */
export function addRectRoom(
  spec: RoomRectSpec,
  created?: (ids: { roomId: string; wallIds: string[] }) => void,
): Command {
  return {
    label: `Add room ${spec.name}`,
    run(scene, { ids }) {
      if (spec.width <= 0 || spec.depth <= 0 || spec.height <= 0) {
        throw new CommandError('Room dimensions must be positive');
      }
      const outline = rectangle(roundP(spec.origin), mm(spec.width), mm(spec.depth)).map(
        roundP,
      ) as Room['outline'];
      const provenance: Room['provenance'] =
        spec.source === 'ai'
          ? {
              source: 'ai',
              reviewed: true,
              ...(spec.confidence !== undefined
                ? { confidence: Math.min(1, Math.max(0, spec.confidence)) }
                : {}),
            }
          : { source: spec.source ?? 'manual' };
      const room: Room = {
        id: ids(),
        name: spec.name,
        type: spec.type,
        outline,
        ceiling: flatCeiling(mm(spec.height)),
        provenance,
      };
      const walls: Wall[] = outline.map((p, i) => ({
        id: ids(),
        start: p,
        end: outline[(i + 1) % outline.length] as P2,
        thickness: spec.wallThickness ?? 0.1,
        height: mm(spec.height),
        provenance,
      }));
      created?.({ roomId: room.id, wallIds: walls.map((w) => w.id) });
      return mapFloor(scene, spec.floorId, (f) => ({
        ...f,
        rooms: [...f.rooms, room],
        walls: [...f.walls, ...walls],
      }));
    },
  };
}

export function addWall(
  floorId: string,
  start: P2,
  end: P2,
  thickness = 0.1,
  height = 2.7,
): Command {
  return {
    label: 'Add wall',
    run: (scene, { ids }) =>
      mapFloor(scene, floorId, (f) => ({
        ...f,
        walls: [
          ...f.walls,
          {
            id: ids(),
            start: roundP(start),
            end: roundP(end),
            thickness,
            height,
            provenance: manual,
          },
        ],
      })),
  };
}

export function updateWall(
  wallId: string,
  patch: Partial<Omit<Wall, 'id'>>,
  mergeKey?: string,
): Command {
  return {
    label: 'Edit wall',
    ...(mergeKey ? { mergeKey } : {}),
    run(scene) {
      const floor = floorOfWall(scene, wallId);
      const clean: Partial<Wall> = { ...patch };
      if (patch.start) clean.start = roundP(patch.start);
      if (patch.end) clean.end = roundP(patch.end);
      return mapFloor(scene, floor.id, (f) => ({
        ...f,
        walls: f.walls.map((w) => (w.id === wallId ? { ...w, ...clean } : w)),
      }));
    },
  };
}

/** Deletes a wall and the openings it hosts. */
export function deleteWall(wallId: string): Command {
  return {
    label: 'Delete wall',
    run(scene) {
      const floor = floorOfWall(scene, wallId);
      return mapFloor(scene, floor.id, (f) => ({
        ...f,
        walls: f.walls.filter((w) => w.id !== wallId),
        openings: f.openings.filter((o) => o.wallId !== wallId),
      }));
    },
  };
}

export type OpeningSpec = Omit<Opening, 'id' | 'provenance'>;

export const OPENING_DEFAULTS: Record<
  Opening['kind'],
  { width: number; height: number; sillHeight: number }
> = {
  door: { width: 0.8, height: 2.1, sillHeight: 0 },
  window: { width: 1.2, height: 1.2, sillHeight: 0.9 },
  passage: { width: 0.9, height: 2.1, sillHeight: 0 },
};

/**
 * French window ("porta finestra", M9, ADR 0021): a window down to the floor. No schema change,
 * it is a window with a sill under 5 cm; the 2D and 3D views draw it as a glazed door.
 */
export const FRENCH_WINDOW = { width: 1.2, height: 2.2, sillHeight: 0 } as const;

export const isFrenchWindow = (o: Pick<Opening, 'kind' | 'sillHeight'>): boolean =>
  o.kind === 'window' && o.sillHeight < 0.05;

export function addOpening(spec: OpeningSpec, created?: (id: string) => void): Command {
  return {
    label: `Add ${spec.kind}`,
    run(scene, { ids }) {
      const floor = floorOfWall(scene, spec.wallId);
      const id = ids();
      created?.(id);
      // Fitted under the wall top, which follows sloped ceilings (M10).
      return mapFloor(scene, floor.id, (f) => ({
        ...f,
        openings: [
          ...f.openings,
          fitOpening(f, { ...spec, offset: mm(spec.offset), id, provenance: manual }),
        ],
      }));
    },
  };
}

export function updateOpening(
  openingId: string,
  patch: Partial<OpeningSpec>,
  mergeKey?: string,
): Command {
  return {
    label: 'Edit opening',
    ...(mergeKey ? { mergeKey } : {}),
    run(scene) {
      const floor = scene.geometry.floors.find((f) => f.openings.some((o) => o.id === openingId));
      if (!floor) throw new CommandError(`Unknown opening "${openingId}"`);
      return mapFloor(scene, floor.id, (f) => ({
        ...f,
        openings: f.openings.map((o) =>
          o.id === openingId ? fitOpening(f, { ...o, ...patch }) : o,
        ),
      }));
    },
  };
}

export function deleteOpening(openingId: string): Command {
  return {
    label: 'Delete opening',
    run(scene) {
      const floor = scene.geometry.floors.find((f) => f.openings.some((o) => o.id === openingId));
      if (!floor) throw new CommandError(`Unknown opening "${openingId}"`);
      return mapFloor(scene, floor.id, (f) => ({
        ...f,
        openings: f.openings.filter((o) => o.id !== openingId),
      }));
    },
  };
}

export function updateRoom(
  roomId: string,
  patch: Partial<Pick<Room, 'name' | 'type' | 'ceiling' | 'outline'>>,
): Command {
  return {
    label: 'Edit room',
    run(scene) {
      const floor = scene.geometry.floors.find((f) => f.rooms.some((r) => r.id === roomId));
      if (!floor) throw new CommandError(`Unknown room "${roomId}"`);
      return mapFloor(scene, floor.id, (f) => ({
        ...f,
        rooms: f.rooms.map((r) => {
          if (r.id !== roomId) return r;
          const next = { ...r, ...patch };
          // A new outline keeps a preset ceiling consistent (e.g. the gable ridge stays centred).
          if (patch.outline && !patch.ceiling) {
            next.ceiling = applyPreset(r.ceiling.preset, patch.outline, r.ceiling);
          }
          return next;
        }),
      }));
    },
  };
}

/** Deletes a room; furniture assigned to it loses the room link (it stays on the floor). */
export function deleteRoom(roomId: string): Command {
  return {
    label: 'Delete room',
    run(scene) {
      const floor = scene.geometry.floors.find((f) => f.rooms.some((r) => r.id === roomId));
      if (!floor) throw new CommandError(`Unknown room "${roomId}"`);
      const next = mapFloor(scene, floor.id, (f) => ({
        ...f,
        rooms: f.rooms.filter((r) => r.id !== roomId),
      }));
      return {
        ...next,
        variant: {
          ...next.variant,
          furniture: next.variant.furniture.map((it) => {
            if (it.roomId !== roomId) return it;
            const { roomId: _drop, ...rest } = it;
            return rest;
          }),
          materials: next.variant.materials.filter(
            (m) => m.targetKind === 'wall' || m.targetId !== roomId,
          ),
        },
      };
    },
  };
}

// ---------------------------------------------------------------- furniture commands

export interface FurnitureSpec {
  assetId: string;
  floorId: string;
  roomId?: string;
  label?: string;
  position: { x: number; y: number; z: number };
  rotationY?: number;
  dimensions: { x: number; y: number; z: number };
  provenance?: FurnitureItem['provenance'];
}

export function addFurniture(spec: FurnitureSpec, created?: (id: string) => void): Command {
  return {
    label: `Add ${spec.label ?? spec.assetId}`,
    run(scene, { ids }) {
      if (!scene.geometry.floors.some((f) => f.id === spec.floorId)) {
        throw new CommandError(`Unknown floor "${spec.floorId}"`);
      }
      const id = ids();
      created?.(id);
      const item: FurnitureItem = {
        id,
        assetId: spec.assetId,
        floorId: spec.floorId,
        ...(spec.roomId ? { roomId: spec.roomId } : {}),
        ...(spec.label ? { label: spec.label } : {}),
        position: { x: mm(spec.position.x), y: mm(spec.position.y), z: mm(spec.position.z) },
        rotationY: normalizeAngle(spec.rotationY ?? 0),
        scale: { x: 1, y: 1, z: 1 },
        dimensions: spec.dimensions,
        provenance: spec.provenance ?? manual,
      };
      return {
        ...scene,
        variant: { ...scene.variant, furniture: [...scene.variant.furniture, item] },
      };
    },
  };
}

export type FurniturePatch = Partial<
  Pick<FurnitureItem, 'position' | 'rotationY' | 'scale' | 'roomId' | 'label' | 'locked'>
>;

export function updateFurniture(id: string, patch: FurniturePatch, mergeKey?: string): Command {
  return {
    label: 'Edit furniture',
    ...(mergeKey ? { mergeKey } : {}),
    run: (scene) =>
      mapFurniture(scene, id, (f) => {
        if (f.locked && patch.locked === undefined) throw new CommandError('Furniture is locked');
        const next = { ...f, ...patch };
        if (patch.position)
          next.position = {
            x: mm(patch.position.x),
            y: mm(patch.position.y),
            z: mm(patch.position.z),
          };
        if (patch.rotationY !== undefined) next.rotationY = normalizeAngle(patch.rotationY);
        return next;
      }),
  };
}

export const moveFurniture = (id: string, x: number, z: number, mergeKey?: string): Command => ({
  label: 'Move furniture',
  ...(mergeKey ? { mergeKey } : {}),
  run(scene, ctx) {
    const item = scene.variant.furniture.find((f) => f.id === id);
    if (!item) throw new CommandError(`Unknown furniture "${id}"`);
    return updateFurniture(id, { position: { x, y: item.position.y, z } }).run(scene, ctx);
  },
});

export const rotateFurniture = (id: string, rotationY: number, mergeKey?: string): Command => ({
  ...updateFurniture(id, { rotationY }, mergeKey),
  label: 'Rotate furniture',
});

export function deleteFurniture(ids: readonly string[]): Command {
  return {
    label: ids.length > 1 ? `Delete ${ids.length} items` : 'Delete furniture',
    run(scene) {
      const set = new Set(ids);
      const furniture = scene.variant.furniture.filter((f) => !set.has(f.id));
      if (furniture.length === scene.variant.furniture.length)
        throw new CommandError('Nothing to delete');
      return { ...scene, variant: { ...scene.variant, furniture } };
    },
  };
}

/** Duplicates an item, offset by `offset` metres on X and Z so it is visible. */
export function duplicateFurniture(
  id: string,
  offset = 0.3,
  created?: (id: string) => void,
): Command {
  return {
    label: 'Duplicate furniture',
    run(scene, { ids }) {
      const src = scene.variant.furniture.find((f) => f.id === id);
      if (!src) throw new CommandError(`Unknown furniture "${id}"`);
      const copy: FurnitureItem = {
        ...src,
        id: ids(),
        position: {
          ...src.position,
          x: mm(src.position.x + offset),
          z: mm(src.position.z + offset),
        },
        provenance: manual,
      };
      delete copy.locked;
      created?.(copy.id);
      return {
        ...scene,
        variant: { ...scene.variant, furniture: [...scene.variant.furniture, copy] },
      };
    },
  };
}

/** Applies several commands as one undo step. */
export function batch(label: string, commands: readonly Command[]): Command {
  return { label, run: (scene, ctx) => commands.reduce((s, c) => c.run(s, ctx), scene) };
}
