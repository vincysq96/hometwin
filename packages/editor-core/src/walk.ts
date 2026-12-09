import type { Floor, HomeScene } from '@hometwin/scene-schema';
import { projectOnSegment, type P2 } from './geometry';
import { stairGeometry, type StepBox } from './structures';

/**
 * Walking through the home (M10, M6 debt): the ground under the walker follows the stair steps,
 * the walker changes floor at the top and the bottom of a stair, and walls stop it except where a
 * door, passage or French window opens. Pure functions; the 3D view calls `walkStep` each frame.
 */

/** Highest step the walker climbs in one move (m); anything higher blocks like a wall. */
export const MAX_STEP_UP = 0.4;
/** Distance kept from a wall's face (m). */
export const WALL_CLEARANCE = 0.2;

export interface WalkState {
  floorId: string;
  position: P2;
  /** Height of the walker's feet above the ground floor's zero (world y). */
  feet: number;
}

interface PlacedBox extends StepBox {
  /** Top of the box in world y. */
  top: number;
}

/** Steps and landings of the stairs that start on `floor`, in world y. */
function stairBoxesOf(scene: HomeScene, floor: Floor): { boxes: PlacedBox[]; toFloorId: string }[] {
  return (floor.stairs ?? []).flatMap((stair) => {
    const to = scene.geometry.floors.find((f) => f.id === stair.toFloorId);
    const rise = to ? to.elevation - floor.elevation : 0;
    if (!to || rise <= 1e-6) return [];
    const g = stairGeometry(stair, rise);
    const boxes = [...g.steps, ...g.landings].map((b) => ({
      ...b,
      top: floor.elevation + b.center.y + b.size.y / 2,
    }));
    return [{ boxes, toFloorId: to.id }];
  });
}

/** Whether a plan point lies inside a step box (its local u axis points at −rotationY). */
function insideBox(b: StepBox, p: P2): boolean {
  const phi = -b.rotationY;
  const dx = p.x - b.center.x;
  const dz = p.z - b.center.z;
  const u = dx * Math.cos(phi) + dz * Math.sin(phi);
  const v = -dx * Math.sin(phi) + dz * Math.cos(phi);
  return Math.abs(u) <= b.size.x / 2 + 1e-9 && Math.abs(v) <= b.size.z / 2 + 1e-9;
}

/** World height of the ground at `p` on `floor`: the floor, or the top of the step under it. */
export function groundAt(scene: HomeScene, floor: Floor, p: P2): number {
  let top = floor.elevation;
  for (const { boxes } of stairBoxesOf(scene, floor)) {
    for (const b of boxes) if (insideBox(b, p) && b.top > top) top = b.top;
  }
  return top;
}

/** Stair of a lower floor whose top lands on `floor` and whose steps contain `p`. */
function stairBelow(scene: HomeScene, floor: Floor, p: P2): Floor | undefined {
  return scene.geometry.floors.find(
    (f) =>
      f.elevation < floor.elevation &&
      stairBoxesOf(scene, f).some(
        (s) => s.toFloorId === floor.id && s.boxes.some((b) => insideBox(b, p)),
      ),
  );
}

/** Whether moving to `to` brings the walker closer than the clearance to a wall it cannot pass. */
function blockedByWall(floor: Floor, from: P2, to: P2): boolean {
  return floor.walls.some((w) => {
    const near = projectOnSegment(to, w);
    const limit = w.thickness / 2 + WALL_CLEARANCE;
    if (near.distance >= limit) return false;
    // Moving away from the wall is always allowed (no getting stuck).
    if (projectOnSegment(from, w).distance <= near.distance) return false;
    const len = Math.hypot(w.end.x - w.start.x, w.end.z - w.start.z);
    const along = near.t * len;
    const passable = floor.openings.some(
      (o) =>
        o.wallId === w.id &&
        (o.kind === 'door' || o.kind === 'passage' || o.sillHeight < 0.05) &&
        along >= o.offset + 0.05 &&
        along <= o.offset + o.width - 0.05,
    );
    return !passable;
  });
}

/**
 * One move of the walker towards `to`. Stays put when a wall or a step too high is in the way;
 * climbs or descends the step under it; switches to the upper floor when it steps off the top of
 * a stair, and to the lower floor when it steps onto a stair coming up from below.
 */
export function walkStep(scene: HomeScene, state: WalkState, to: P2): WalkState {
  const floors = scene.geometry.floors;
  const floor = floors.find((f) => f.id === state.floorId);
  if (!floor) return state;
  if (blockedByWall(floor, state.position, to)) return state;

  // Going down: onto the top of a stair that comes up from the floor below.
  const below = stairBelow(scene, floor, to);
  if (below) {
    const g = groundAt(scene, below, to);
    if (state.feet - g <= MAX_STEP_UP) return { floorId: below.id, position: to, feet: g };
  }

  const ground = groundAt(scene, floor, to);
  if (ground - state.feet > MAX_STEP_UP) return state;

  // Going up: leaving the stair near the level of a floor it leads to.
  for (const s of stairBoxesOf(scene, floor)) {
    const upper = floors.find((f) => f.id === s.toFloorId);
    const onStair = s.boxes.some((b) => insideBox(b, to));
    if (upper && !onStair && upper.elevation - state.feet <= MAX_STEP_UP) {
      return { floorId: upper.id, position: to, feet: upper.elevation };
    }
  }
  return { floorId: floor.id, position: to, feet: ground };
}
