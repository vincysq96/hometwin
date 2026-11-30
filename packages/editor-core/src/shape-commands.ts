import type { Floor, HomeScene, Opening, Room, RoomType, Wall } from '@hometwin/scene-schema';
import { applyPreset, flatCeiling } from './ceiling';
import { CommandError, mapFloor, type Command } from './commands';
import { cross, mm, polygonArea, roundP, signedArea, sub, type P2 } from './geometry';

/**
 * Rooms of any shape (M6): create a polygon room with one wall per side, and edit its outline
 * vertex by vertex. Corners shared with neighbouring rooms move together, walls follow, and a
 * preset ceiling (e.g. a gable) is recomputed for the new outline.
 */

const TOL = 0.001; // 1 mm: points closer than this are the same corner
const same = (a: P2, b: P2) => Math.abs(a.x - b.x) <= TOL && Math.abs(a.z - b.z) <= TOL;
const MIN_AREA = 0.5; // m²

function segmentsCross(a: P2, b: P2, c: P2, d: P2): boolean {
  const d1 = cross(sub(b, a), sub(c, a));
  const d2 = cross(sub(b, a), sub(d, a));
  const d3 = cross(sub(d, c), sub(a, c));
  const d4 = cross(sub(d, c), sub(b, c));
  return d1 * d2 < -1e-12 && d3 * d4 < -1e-12;
}

/** Why an outline cannot be a room, or undefined when it is fine. */
export function outlineProblem(outline: readonly P2[]): string | undefined {
  if (outline.length < 3) return 'A room needs at least 3 corners';
  for (let i = 0; i < outline.length; i++) {
    if (same(outline[i] as P2, outline[(i + 1) % outline.length] as P2)) {
      return 'Two consecutive corners are in the same place';
    }
  }
  const n = outline.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue; // adjacent edges share a corner
      const a = outline[i] as P2;
      const b = outline[(i + 1) % n] as P2;
      const c = outline[j] as P2;
      const d = outline[(j + 1) % n] as P2;
      if (segmentsCross(a, b, c, d)) return 'The outline crosses itself';
    }
  }
  if (polygonArea(outline) < MIN_AREA) return 'The room is too small (less than 0.5 m²)';
  return undefined;
}

/** Counter-clockwise (positive signed area) outline, rounded to the millimetre. */
export function normaliseOutline(outline: readonly P2[]): P2[] {
  const pts = outline.map(roundP);
  return signedArea(pts) < 0 ? [...pts].reverse() : pts;
}

export interface PolygonRoomSpec {
  floorId: string;
  name: string;
  type: RoomType;
  outline: readonly P2[];
  height: number;
  wallThickness?: number;
  provenance?: Room['provenance'];
}

/** Adds a room of any (simple) shape with one wall along each side. */
export function addPolygonRoom(
  spec: PolygonRoomSpec,
  created?: (ids: { roomId: string; wallIds: string[] }) => void,
): Command {
  return {
    label: `Add room ${spec.name}`,
    run(scene, { ids }) {
      const outline = normaliseOutline(spec.outline);
      const problem = outlineProblem(outline);
      if (problem) throw new CommandError(problem);
      if (!(spec.height > 0)) throw new CommandError('Room dimensions must be positive');
      const provenance = spec.provenance ?? { source: 'manual' as const };
      const room: Room = {
        id: ids(),
        name: spec.name,
        type: spec.type,
        outline: outline as Room['outline'],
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

const wallLen = (w: Pick<Wall, 'start' | 'end'>) =>
  Math.hypot(w.end.x - w.start.x, w.end.z - w.start.z);

/** Keeps openings inside their (possibly shorter) wall; drops those that no longer fit. */
function fitOpenings(floor: Floor): Opening[] {
  const lengths = new Map(floor.walls.map((w) => [w.id, wallLen(w)]));
  return floor.openings.flatMap((o) => {
    const len = lengths.get(o.wallId);
    if (len === undefined || o.width > len - 0.02) return [];
    return [{ ...o, offset: mm(Math.min(Math.max(o.offset, 0), len - o.width)) }];
  });
}

function withRooms(floor: Floor, changed: Map<string, P2[]>): Floor {
  return {
    ...floor,
    rooms: floor.rooms.map((r): Room => {
      const outline = changed.get(r.id);
      if (!outline) return r;
      return {
        ...r,
        outline: outline as Room['outline'],
        ceiling: applyPreset(r.ceiling.preset, outline, r.ceiling),
      };
    }),
  };
}

function checkRooms(changed: Map<string, P2[]>): void {
  for (const outline of changed.values()) {
    const problem = outlineProblem(outline);
    if (problem) throw new CommandError(problem);
  }
}

/**
 * Moves a corner: every room vertex and wall end at `from` on the floor goes to `to`, so shared
 * corners stay shared. Use one `mergeKey` per drag gesture so the whole drag is one undo step.
 */
export function moveCorner(floorId: string, from: P2, to: P2, mergeKey?: string): Command {
  return {
    label: 'Move corner',
    ...(mergeKey ? { mergeKey } : {}),
    run(scene) {
      const target = roundP(to);
      return mapFloor(scene, floorId, (f) => {
        const changed = new Map<string, P2[]>();
        for (const r of f.rooms) {
          if (r.outline.some((p) => same(p, from))) {
            changed.set(
              r.id,
              r.outline.map((p) => (same(p, from) ? target : p)),
            );
          }
        }
        checkRooms(changed);
        const moved: Floor = {
          ...withRooms(f, changed),
          walls: f.walls.map((w) => ({
            ...w,
            start: same(w.start, from) ? target : w.start,
            end: same(w.end, from) ? target : w.end,
          })),
        };
        if (moved.walls.some((w) => wallLen(w) < TOL)) {
          throw new CommandError('A wall would have zero length');
        }
        return { ...moved, openings: fitOpenings(moved) };
      });
    },
  };
}

/**
 * Adds a corner on a side of the room (e.g. to turn a rectangle into an L). Neighbouring rooms
 * sharing that side get the corner too, and the wall along it is split in two (its openings go to
 * the half they are on).
 */
export function insertCorner(roomId: string, edgeIndex: number, at: P2): Command {
  return {
    label: 'Add corner',
    run(scene, { ids }) {
      const floor = scene.geometry.floors.find((fl) => fl.rooms.some((r) => r.id === roomId));
      if (!floor) throw new CommandError(`Unknown room "${roomId}"`);
      const room = floor.rooms.find((r) => r.id === roomId) as Room;
      const a = room.outline[edgeIndex];
      const b = room.outline[(edgeIndex + 1) % room.outline.length];
      if (!a || !b) throw new CommandError('Unknown side');
      const p = roundP(at);
      return mapFloor(scene, floor.id, (f) => {
        const changed = new Map<string, P2[]>();
        for (const r of f.rooms) {
          const out: P2[] = [];
          for (let i = 0; i < r.outline.length; i++) {
            const q = r.outline[i] as P2;
            const n = r.outline[(i + 1) % r.outline.length] as P2;
            out.push(q);
            if ((same(q, a) && same(n, b)) || (same(q, b) && same(n, a))) out.push(p);
          }
          if (out.length > r.outline.length) changed.set(r.id, out);
        }
        checkRooms(changed);
        const walls: Wall[] = [];
        const openings: Opening[] = [...f.openings];
        for (const w of f.walls) {
          const along =
            (same(w.start, a) && same(w.end, b)) || (same(w.start, b) && same(w.end, a));
          if (!along) {
            walls.push(w);
            continue;
          }
          const first = { ...w, end: p };
          const second = { ...w, id: ids(), start: p };
          walls.push(first, second);
          const split = wallLen(first);
          for (let i = 0; i < openings.length; i++) {
            const o = openings[i] as Opening;
            if (o.wallId === w.id && o.offset >= split) {
              openings[i] = { ...o, wallId: second.id, offset: mm(o.offset - split) };
            }
          }
        }
        const next = { ...withRooms(f, changed), walls, openings };
        return { ...next, openings: fitOpenings(next) };
      });
    },
  };
}

/** Removes a corner of one room (at least 3 remain); its two walls become one straight wall. */
export function removeCorner(roomId: string, index: number): Command {
  return {
    label: 'Remove corner',
    run(scene) {
      const floor = scene.geometry.floors.find((fl) => fl.rooms.some((r) => r.id === roomId));
      if (!floor) throw new CommandError(`Unknown room "${roomId}"`);
      const room = floor.rooms.find((r) => r.id === roomId) as Room;
      if (room.outline.length <= 3) throw new CommandError('A room needs at least 3 corners');
      const v = room.outline[index];
      if (!v) throw new CommandError('Unknown corner');
      const prev = room.outline[(index - 1 + room.outline.length) % room.outline.length] as P2;
      const next = room.outline[(index + 1) % room.outline.length] as P2;
      return mapFloor(scene, floor.id, (f) => {
        const outline = room.outline.filter((_, i) => i !== index);
        const changed = new Map([[roomId, outline]]);
        checkRooms(changed);
        const isEdge = (w: Wall, p: P2, q: P2) =>
          (same(w.start, p) && same(w.end, q)) || (same(w.start, q) && same(w.end, p));
        const w1 = f.walls.find((w) => isEdge(w, prev, v));
        const w2 = f.walls.find((w) => isEdge(w, v, next));
        let walls = f.walls;
        if (w1 && w2) {
          walls = f.walls
            .filter((w) => w.id !== w2.id)
            .map((w) => (w.id === w1.id ? { ...w, start: prev, end: next } : w));
        }
        const merged = {
          ...withRooms(f, changed),
          walls,
          openings: f.openings.filter((o) => !w2 || o.wallId !== w2.id),
        };
        return { ...merged, openings: fitOpenings(merged) };
      });
    },
  };
}

/** Rooms on a floor that contain a given corner (for the plan's vertex handles). */
export function cornersOf(scene: HomeScene, floorId: string): P2[] {
  const floor = scene.geometry.floors.find((f) => f.id === floorId);
  const out: P2[] = [];
  for (const r of floor?.rooms ?? []) {
    for (const p of r.outline) if (!out.some((q) => same(q, p))) out.push(p);
  }
  return out;
}
