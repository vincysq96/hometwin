import type { HomeScene } from '@hometwin/scene-schema';
import { addOpening, addRectRoom, CommandError, OPENING_DEFAULTS, type Command } from './commands';
import { bounds, mm, type P2 } from './geometry';
import type { ParsedRoom, Side } from './text-parser';

export const DEFAULT_CEILING = 2.7;
export const ROOM_GAP = 1;

/** Plan orientation (ADR 0003): north = -Z (top of the plan), east = +X. */
const SIDE_EDGE: Record<Side, number> = { north: 0, east: 1, south: 2, west: 3 };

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
        const lengths = [room.width, room.depth, room.width, room.depth];
        for (const side of Object.keys(SIDE_EDGE) as Side[]) {
          const onSide = room.openings.filter((o) => o.side === side);
          const edge = SIDE_EDGE[side];
          const wallId = wallIds[edge];
          const len = lengths[edge] ?? 0;
          onSide.forEach((o, i) => {
            const d = OPENING_DEFAULTS[o.kind];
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
