import type { HomeGeometry, VariantLayout } from './generated/types.v2';

/** A semantic problem that JSON Schema cannot express (references, uniqueness, geometry). */
export interface IntegrityIssue {
  path: string;
  code:
    | 'duplicate-id'
    | 'unknown-wall'
    | 'unknown-floor'
    | 'unknown-room'
    | 'degenerate-wall'
    | 'opening-out-of-wall'
    | 'opening-taller-than-wall'
    | 'stair-to-same-floor';
  message: string;
}

const EPS = 1e-6;

function wallLength(w: { start: { x: number; z: number }; end: { x: number; z: number } }): number {
  return Math.hypot(w.end.x - w.start.x, w.end.z - w.start.z);
}

/**
 * Checks referential and geometric invariants of the home geometry.
 * Mirrored in Python (hometwin_scene_schema.integrity); both are tested against the same fixtures.
 */
export function checkGeometryIntegrity(geometry: HomeGeometry): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const seen = new Set<string>();
  const claim = (id: string, path: string): void => {
    if (seen.has(id)) {
      issues.push({ path, code: 'duplicate-id', message: `Duplicate id "${id}"` });
    }
    seen.add(id);
  };

  const floorIds = new Set(geometry.floors.map((f) => f.id));
  geometry.floors.forEach((floor, fi) => {
    const fp = `/floors/${fi}`;
    claim(floor.id, `${fp}/id`);
    const walls = new Map<string, (typeof floor.walls)[number]>();
    floor.walls.forEach((wall, wi) => {
      claim(wall.id, `${fp}/walls/${wi}/id`);
      walls.set(wall.id, wall);
      if (wallLength(wall) < EPS) {
        issues.push({
          path: `${fp}/walls/${wi}`,
          code: 'degenerate-wall',
          message: `Wall "${wall.id}" has zero length`,
        });
      }
    });
    floor.rooms.forEach((room, ri) => {
      claim(room.id, `${fp}/rooms/${ri}/id`);
      room.beams?.forEach((b, bi) => {
        claim(b.id, `${fp}/rooms/${ri}/beams/${bi}/id`);
      });
      room.skylights?.forEach((s, si) => {
        claim(s.id, `${fp}/rooms/${ri}/skylights/${si}/id`);
      });
    });
    floor.voids?.forEach((v, vi) => {
      claim(v.id, `${fp}/voids/${vi}/id`);
    });
    floor.stairs?.forEach((st, si) => {
      const sp = `${fp}/stairs/${si}`;
      claim(st.id, `${sp}/id`);
      if (!floorIds.has(st.toFloorId)) {
        issues.push({
          path: `${sp}/toFloorId`,
          code: 'unknown-floor',
          message: `Stair "${st.id}" leads to unknown floor "${st.toFloorId}"`,
        });
      } else if (st.toFloorId === floor.id) {
        issues.push({
          path: `${sp}/toFloorId`,
          code: 'stair-to-same-floor',
          message: `Stair "${st.id}" must lead to another floor`,
        });
      }
    });
    floor.openings.forEach((opening, oi) => {
      const op = `${fp}/openings/${oi}`;
      claim(opening.id, `${op}/id`);
      const wall = walls.get(opening.wallId);
      if (!wall) {
        issues.push({
          path: `${op}/wallId`,
          code: 'unknown-wall',
          message: `Opening "${opening.id}" references unknown wall "${opening.wallId}" on this floor`,
        });
        return;
      }
      if (opening.offset + opening.width > wallLength(wall) + EPS) {
        issues.push({
          path: op,
          code: 'opening-out-of-wall',
          message: `Opening "${opening.id}" extends beyond the end of wall "${wall.id}"`,
        });
      }
      if (opening.sillHeight + opening.height > wall.height + EPS) {
        issues.push({
          path: op,
          code: 'opening-taller-than-wall',
          message: `Opening "${opening.id}" is taller than wall "${wall.id}"`,
        });
      }
    });
  });
  return issues;
}

/** Checks that a variant only references floors/rooms/walls that exist in the geometry. */
export function checkVariantIntegrity(
  geometry: HomeGeometry,
  variant: VariantLayout,
): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const floorIds = new Set(geometry.floors.map((f) => f.id));
  const roomIds = new Set(geometry.floors.flatMap((f) => f.rooms.map((r) => r.id)));
  const wallIds = new Set(geometry.floors.flatMap((f) => f.walls.map((w) => w.id)));
  const seen = new Set<string>();

  variant.furniture.forEach((item, i) => {
    const p = `/furniture/${i}`;
    if (seen.has(item.id)) {
      issues.push({ path: `${p}/id`, code: 'duplicate-id', message: `Duplicate id "${item.id}"` });
    }
    seen.add(item.id);
    if (!floorIds.has(item.floorId)) {
      issues.push({
        path: `${p}/floorId`,
        code: 'unknown-floor',
        message: `Furniture "${item.id}" references unknown floor "${item.floorId}"`,
      });
    }
    if (item.roomId !== undefined && !roomIds.has(item.roomId)) {
      issues.push({
        path: `${p}/roomId`,
        code: 'unknown-room',
        message: `Furniture "${item.id}" references unknown room "${item.roomId}"`,
      });
    }
  });
  variant.materials.forEach((m, i) => {
    const isWall = m.targetKind === 'wall';
    if (!(isWall ? wallIds : roomIds).has(m.targetId)) {
      issues.push({
        path: `/materials/${i}/targetId`,
        code: isWall ? 'unknown-wall' : 'unknown-room',
        message: `Material assignment references unknown ${m.targetKind} "${m.targetId}"`,
      });
    }
  });
  return issues;
}
