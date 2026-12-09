import type { HomeScene, Wall } from '@hometwin/scene-schema';
import {
  addOpening,
  addRectRoom,
  CommandError,
  FRENCH_WINDOW,
  OPENING_DEFAULTS,
  type Command,
} from './commands';
import { bounds, mm, pointInPolygon, type P2 } from './geometry';
import { addPolygonRoom } from './shape-commands';
import { parsedOutline, type ParsedRoom, type Side } from './text-parser';

export const DEFAULT_CEILING = 2.7;
export const ROOM_GAP = 1;

/** Plan orientation (ADR 0003): north = -Z (top of the plan), east = +X. */
const SIDE_EDGE: Record<Side, number> = { north: 0, east: 1, south: 2, west: 3 };

const OUTWARD: Record<Side, P2> = {
  north: { x: 0, z: -1 },
  south: { x: 0, z: 1 },
  east: { x: 1, z: 0 },
  west: { x: -1, z: 0 },
};

/** The longest wall of a room facing `side` (the room is on the other side of it). */
function longestFacing(
  walls: readonly Wall[],
  outline: readonly P2[],
  side: Side,
): Wall | undefined {
  const out = OUTWARD[side];
  return walls
    .filter((w) => {
      const dx = w.end.x - w.start.x;
      const dz = w.end.z - w.start.z;
      if (Math.abs(dx * out.x + dz * out.z) > 1e-6) return false; // must run across `out`
      const mid = { x: (w.start.x + w.end.x) / 2, z: (w.start.z + w.end.z) / 2 };
      return pointInPolygon({ x: mid.x - out.x * 0.01, z: mid.z - out.z * 0.01 }, outline);
    })
    .sort(
      (a, b) =>
        Math.hypot(b.end.x - b.start.x, b.end.z - b.start.z) -
        Math.hypot(a.end.x - a.start.x, a.end.z - a.start.z),
    )[0];
}

/** Where to put new rooms: to the right of everything on the floor, aligned to z = 0. */
export function nextRoomOrigin(scene: HomeScene, floorId: string): P2 {
  const floor = scene.geometry.floors.find((f) => f.id === floorId);
  const pts = floor?.walls.flatMap((w) => [w.start, w.end]) ?? [];
  const b = bounds(pts);
  return b ? { x: mm(b.maxX + ROOM_GAP), z: mm(Math.min(0, b.minZ)) } : { x: 0, z: 0 };
}

/**
 * One undoable command creating the parsed rooms side by side, each with its walls and openings.
 * Openings on the same side are spread evenly along the wall.
 */
export function roomsFromParsed(
  parsed: readonly ParsedRoom[],
  floorId: string,
  defaultHeight = DEFAULT_CEILING,
): Command {
  return {
    label: parsed.length === 1 ? `Add ${parsed[0]?.name ?? 'room'}` : `Add ${parsed.length} rooms`,
    run(scene, ctx) {
      if (parsed.length === 0) throw new CommandError('No rooms to add');
      let current = scene;
      for (const room of parsed) {
        const origin = nextRoomOrigin(current, floorId);
        const height = room.height ?? defaultHeight;
        let wallIds: string[] = [];
        if (room.shape) {
          const outline = parsedOutline(room).map((p) => ({
            x: p.x + origin.x,
            z: p.z + origin.z,
          }));
          current = addPolygonRoom(
            {
              floorId,
              name: room.name,
              type: room.type,
              outline,
              height,
              provenance: { source: 'text' },
            },
            (ids) => (wallIds = ids.wallIds),
          ).run(current, ctx);
        } else {
          current = addRectRoom(
            {
              floorId,
              name: room.name,
              type: room.type,
              origin,
              width: room.width,
              depth: room.depth,
              height,
              source: 'text',
            },
            (ids) => (wallIds = ids.wallIds),
          ).run(current, ctx);
        }
        const floorNow = current.geometry.floors.find((f) => f.id === floorId);
        const created = (floorNow?.walls ?? []).filter((w) => wallIds.includes(w.id));
        const outlineNow = floorNow?.rooms.at(-1)?.outline ?? [];
        for (const side of Object.keys(SIDE_EDGE) as Side[]) {
          const onSide = room.openings.filter((o) => o.side === side);
          const host = room.shape
            ? longestFacing(created, outlineNow, side)
            : created.find((w) => w.id === wallIds[SIDE_EDGE[side]]);
          const wallId = host?.id;
          const len = host ? Math.hypot(host.end.x - host.start.x, host.end.z - host.start.z) : 0;
          onSide.forEach((o, i) => {
            const d = o.french ? FRENCH_WINDOW : OPENING_DEFAULTS[o.kind];
            const width = Math.min(o.width ?? d.width, len / onSide.length - 0.1);
            const opHeight = Math.min(o.height ?? d.height, height - d.sillHeight - 0.05);
            if (!wallId || width <= 0.2 || opHeight <= 0.2) return;
            const centre = ((i + 1) * len) / (onSide.length + 1);
            current = addOpening({
              wallId,
              kind: o.kind,
              offset: mm(centre - width / 2),
              width: mm(width),
              height: mm(opHeight),
              sillHeight: d.sillHeight,
            }).run(current, ctx);
          });
        }
      }
      return current;
    },
  };
}
