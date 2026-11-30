import type {
  Beam,
  Floor,
  FloorVoid,
  HomeScene,
  Room,
  Skylight,
  Stair,
} from '@hometwin/scene-schema';
import { maxHeight } from './ceiling';
import { CommandError, mapFloor, type Command } from './commands';
import { mm, roundP } from './geometry';
import { stairGeometry } from './structures';

/**
 * Beams, skylights, floors and stairs (M6). Stairs own the stairwell they open in the floor they
 * lead to (a void with id `<stairId>-void`), regenerated whenever the stair changes.
 */

const SLAB = 0.25; // default floor structure thickness between storeys (m)

function roomFloor(scene: HomeScene, roomId: string): { floor: Floor; room: Room } {
  for (const floor of scene.geometry.floors) {
    const room = floor.rooms.find((r) => r.id === roomId);
    if (room) return { floor, room };
  }
  throw new CommandError(`Unknown room "${roomId}"`);
}

function mapRoom(scene: HomeScene, roomId: string, fn: (r: Room) => Room): HomeScene {
  const { floor } = roomFloor(scene, roomId);
  return mapFloor(scene, floor.id, (f) => ({
    ...f,
    rooms: f.rooms.map((r) => (r.id === roomId ? fn(r) : r)),
  }));
}

// ------------------------------------------------------------------------------- beams, skylights

/** Replaces the room's beams (the UI generates them with beamsAcross / ridgeBeam). */
export function setBeams(
  roomId: string,
  beams: readonly Omit<Beam, 'id'>[],
  label = 'Set beams',
): Command {
  return {
    label,
    run(scene, { ids }) {
      return mapRoom(scene, roomId, (r) => {
        const next: Room = { ...r };
        if (beams.length) next.beams = beams.map((b) => ({ ...b, id: ids() }));
        else delete next.beams;
        return next;
      });
    },
  };
}

export function addSkylight(
  roomId: string,
  spec: Omit<Skylight, 'id'>,
  created?: (id: string) => void,
): Command {
  return {
    label: 'Add skylight',
    run(scene, { ids }) {
      const id = ids();
      created?.(id);
      return mapRoom(scene, roomId, (r) => ({
        ...r,
        skylights: [...(r.skylights ?? []), { ...spec, center: roundP(spec.center), id }],
      }));
    },
  };
}

export function updateSkylight(
  skylightId: string,
  patch: Partial<Omit<Skylight, 'id'>>,
  mergeKey?: string,
): Command {
  return {
    label: 'Edit skylight',
    ...(mergeKey ? { mergeKey } : {}),
    run(scene) {
      const room = scene.geometry.floors
        .flatMap((f) => f.rooms)
        .find((r) => r.skylights?.some((s) => s.id === skylightId));
      if (!room) throw new CommandError(`Unknown skylight "${skylightId}"`);
      return mapRoom(scene, room.id, (r) => ({
        ...r,
        skylights: (r.skylights ?? []).map((s) =>
          s.id === skylightId
            ? { ...s, ...patch, ...(patch.center ? { center: roundP(patch.center) } : {}) }
            : s,
        ),
      }));
    },
  };
}

export function deleteSkylight(skylightId: string): Command {
  return {
    label: 'Delete skylight',
    run(scene) {
      const room = scene.geometry.floors
        .flatMap((f) => f.rooms)
        .find((r) => r.skylights?.some((s) => s.id === skylightId));
      if (!room) throw new CommandError(`Unknown skylight "${skylightId}"`);
      return mapRoom(scene, room.id, (r) => {
        const rest = (r.skylights ?? []).filter((s) => s.id !== skylightId);
        const next: Room = { ...r, skylights: rest };
        if (!rest.length) delete next.skylights;
        return next;
      });
    },
  };
}

// ------------------------------------------------------------------------------------ floors

const sortedFloors = (scene: HomeScene) =>
  [...scene.geometry.floors].sort((a, b) => a.level - b.level);

/** Floor-to-floor height above a floor: its tallest ceiling plus the slab (2.70 m + slab if empty). */
export function storeyHeight(floor: Floor): number {
  const tallest = Math.max(2.7, ...floor.rooms.map((r) => maxHeight(r.ceiling, r.outline)));
  return mm(tallest + SLAB);
}

/** Adds an empty floor above the top one (or at `elevation` when given). */
export function addFloor(
  spec: { name: string; elevation?: number },
  created?: (id: string) => void,
): Command {
  return {
    label: `Add floor ${spec.name}`,
    run(scene, { ids }) {
      const top = sortedFloors(scene).at(-1) as Floor;
      const id = ids();
      created?.(id);
      const floor: Floor = {
        id,
        name: spec.name,
        level: top.level + 1,
        elevation: spec.elevation ?? mm(top.elevation + storeyHeight(top)),
        rooms: [],
        walls: [],
        openings: [],
      };
      return {
        ...scene,
        geometry: {
          ...scene.geometry,
          floors: [...scene.geometry.floors, floor] as HomeScene['geometry']['floors'],
        },
      };
    },
  };
}

/** Copies a floor's rooms, walls and openings to a new floor on top (stairs and voids are not
 *  copied: they belong to the floor where they are). */
export function duplicateFloor(
  floorId: string,
  name: string,
  created?: (id: string) => void,
): Command {
  return {
    label: `Duplicate floor`,
    run(scene, { ids }) {
      const src = scene.geometry.floors.find((f) => f.id === floorId);
      if (!src) throw new CommandError(`Unknown floor "${floorId}"`);
      const top = sortedFloors(scene).at(-1) as Floor;
      const wallIds = new Map(src.walls.map((w) => [w.id, ids()]));
      const id = ids();
      created?.(id);
      const floor: Floor = {
        id,
        name,
        level: top.level + 1,
        elevation: mm(top.elevation + storeyHeight(top)),
        rooms: src.rooms.map((r) => {
          const copy: Room = { ...r, id: ids() };
          if (r.beams) copy.beams = r.beams.map((b) => ({ ...b, id: ids() }));
          if (r.skylights) copy.skylights = r.skylights.map((s) => ({ ...s, id: ids() }));
          return copy;
        }),
        walls: src.walls.map((w) => ({ ...w, id: wallIds.get(w.id) as string })),
        openings: src.openings.map((o) => ({
          ...o,
          id: ids(),
          wallId: wallIds.get(o.wallId) as string,
        })),
      };
      return {
        ...scene,
        geometry: {
          ...scene.geometry,
          floors: [...scene.geometry.floors, floor] as HomeScene['geometry']['floors'],
        },
      };
    },
  };
}

export function updateFloor(
  floorId: string,
  patch: Partial<Pick<Floor, 'name' | 'elevation'>>,
): Command {
  return {
    label: 'Edit floor',
    run(scene) {
      const next = mapFloor(scene, floorId, (f) => ({ ...f, ...patch }));
      return regenerateVoids(next);
    },
  };
}

/** Deletes a floor with everything on it: stairs leading to it, their stairwells, and the
 *  furniture and finishes of the variant that were on it. The last floor cannot be deleted. */
export function deleteFloor(floorId: string): Command {
  return {
    label: 'Delete floor',
    run(scene) {
      if (scene.geometry.floors.length <= 1)
        throw new CommandError('A home needs at least one floor');
      const gone = scene.geometry.floors.find((f) => f.id === floorId);
      if (!gone) throw new CommandError(`Unknown floor "${floorId}"`);
      const targets = new Set([...gone.rooms.map((r) => r.id), ...gone.walls.map((w) => w.id)]);
      const floors = scene.geometry.floors
        .filter((f) => f.id !== floorId)
        .map((f) => {
          const stairs = (f.stairs ?? []).filter((s) => s.toFloorId !== floorId);
          const next: Floor = { ...f, stairs };
          if (!stairs.length) delete next.stairs;
          return next;
        }) as HomeScene['geometry']['floors'];
      return regenerateVoids({
        ...scene,
        geometry: { ...scene.geometry, floors },
        variant: {
          ...scene.variant,
          furniture: scene.variant.furniture.filter((i) => i.floorId !== floorId),
          materials: scene.variant.materials.filter((m) => !targets.has(m.targetId)),
        },
      });
    },
  };
}

// ------------------------------------------------------------------------------------ stairs

const voidId = (stairId: string) => `${stairId}-void`;

/** Height a stair climbs: from its floor to the floor it leads to. */
export function stairRise(scene: HomeScene, from: Floor, stair: Pick<Stair, 'toFloorId'>): number {
  const to = scene.geometry.floors.find((f) => f.id === stair.toFloorId);
  if (!to) throw new CommandError(`Unknown floor "${stair.toFloorId}"`);
  const rise = mm(to.elevation - from.elevation);
  if (rise <= 0) throw new CommandError('A stair must lead to a higher floor');
  return rise;
}

/** Rebuilds every stairwell from the stairs that own it (after stairs or elevations change).
 *  Stair-owned voids are recognised by their `-void` id suffix; other voids are left alone. */
function regenerateVoids(scene: HomeScene): HomeScene {
  const wanted = new Map<string, FloorVoid[]>();
  for (const from of scene.geometry.floors) {
    for (const stair of from.stairs ?? []) {
      const outline = stairGeometry(stair, stairRise(scene, from, stair)).footprint;
      const list = wanted.get(stair.toFloorId) ?? [];
      list.push({ id: voidId(stair.id), outline: outline as FloorVoid['outline'] });
      wanted.set(stair.toFloorId, list);
    }
  }
  const floors = scene.geometry.floors.map((f) => {
    const own = (f.voids ?? []).filter((v) => !v.id.endsWith('-void'));
    const voids = [...own, ...(wanted.get(f.id) ?? [])];
    const next: Floor = { ...f, voids };
    if (!voids.length) delete next.voids;
    return next;
  }) as HomeScene['geometry']['floors'];
  return { ...scene, geometry: { ...scene.geometry, floors } };
}

export function addStair(
  floorId: string,
  spec: Omit<Stair, 'id'>,
  created?: (id: string) => void,
): Command {
  return {
    label: 'Add stair',
    run(scene, { ids }) {
      const id = ids();
      created?.(id);
      const stair: Stair = { ...spec, id, origin: roundP(spec.origin) };
      const next = mapFloor(scene, floorId, (f) => ({
        ...f,
        stairs: [...(f.stairs ?? []), stair],
      }));
      const from = next.geometry.floors.find((f) => f.id === floorId) as Floor;
      stairRise(next, from, stair); // validates the target floor
      return regenerateVoids(next);
    },
  };
}

export function updateStair(
  stairId: string,
  patch: Partial<Omit<Stair, 'id'>>,
  mergeKey?: string,
): Command {
  return {
    label: 'Edit stair',
    ...(mergeKey ? { mergeKey } : {}),
    run(scene) {
      const floor = scene.geometry.floors.find((f) => f.stairs?.some((s) => s.id === stairId));
      if (!floor) throw new CommandError(`Unknown stair "${stairId}"`);
      const next = mapFloor(scene, floor.id, (f) => ({
        ...f,
        stairs: (f.stairs ?? []).map((s) =>
          s.id === stairId
            ? { ...s, ...patch, ...(patch.origin ? { origin: roundP(patch.origin) } : {}) }
            : s,
        ),
      }));
      return regenerateVoids(next);
    },
  };
}

export function deleteStair(stairId: string): Command {
  return {
    label: 'Delete stair',
    run(scene) {
      const floor = scene.geometry.floors.find((f) => f.stairs?.some((s) => s.id === stairId));
      if (!floor) throw new CommandError(`Unknown stair "${stairId}"`);
      const next = mapFloor(scene, floor.id, (f) => {
        const stairs = (f.stairs ?? []).filter((s) => s.id !== stairId);
        const out: Floor = { ...f, stairs };
        if (!stairs.length) delete out.stairs;
        return out;
      });
      return regenerateVoids(next);
    },
  };
}
