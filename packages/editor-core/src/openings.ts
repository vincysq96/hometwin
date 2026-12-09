import type { Floor, Opening } from '@hometwin/scene-schema';
import { wallHeightAt, wallTopProfile } from './ceiling';
import { mm } from './geometry';

/** Rounded down to the millimetre, so a clamped head never ends above the limit. */
const mmDown = (v: number): number => Math.floor(v * 1000 + 1e-6) / 1000;

/**
 * Openings under sloped ceilings (M10, M6 debt). A wall's top follows the ceilings of the rooms it
 * bounds, so an opening must fit under the LOWEST point of the wall top across its width. The
 * schema's integrity check only knows the wall's nominal height; this is the editor's stricter
 * check, and commands clamp to it.
 */

/** Smallest gap kept between an opening's head and the wall top (m). */
export const HEAD_CLEARANCE = 0.05;
/** Smallest opening height the editor keeps when clamping (m). */
export const MIN_OPENING_HEIGHT = 0.2;

/** Lowest wall top over the opening's width, in metres above the floor. */
export function openingTop(
  floor: Floor,
  opening: Pick<Opening, 'wallId' | 'offset' | 'width'>,
): number {
  const wall = floor.walls.find((w) => w.id === opening.wallId);
  if (!wall) return Infinity;
  const profile = wallTopProfile(wall, floor.rooms);
  const from = opening.offset;
  const to = opening.offset + opening.width;
  // The profile is piecewise linear: its minimum on [from, to] is at an end or a breakpoint.
  const ts = [from, to, ...profile.map((p) => p.t).filter((t) => t > from && t < to)];
  return Math.min(...ts.map((t) => wallHeightAt(profile, t)));
}

/**
 * Height and sill that fit under `top` with the head clearance: the height shrinks first, then the
 * sill comes down. Returns the opening's own values when it already fits.
 */
export function fitUnder(
  opening: Pick<Opening, 'height' | 'sillHeight'>,
  top: number,
): Pick<Opening, 'height' | 'sillHeight'> {
  const limit = top - HEAD_CLEARANCE;
  if (opening.sillHeight + opening.height <= limit + 1e-9) {
    return { height: opening.height, sillHeight: opening.sillHeight };
  }
  const height = Math.max(MIN_OPENING_HEIGHT, limit - opening.sillHeight);
  const sillHeight = mmDown(Math.max(0, Math.min(opening.sillHeight, limit - height)));
  return { height: mmDown(Math.max(0.01, Math.min(height, limit - sillHeight))), sillHeight };
}

export interface OpeningOverCeiling {
  openingId: string;
  /** Lowest wall top over the opening (m). */
  top: number;
}

/** Openings of the floor whose head is above the wall top (warning for existing scenes). */
export function openingsAboveCeiling(floor: Floor): OpeningOverCeiling[] {
  return floor.openings.flatMap((o) => {
    const top = openingTop(floor, o);
    return o.sillHeight + o.height > top - HEAD_CLEARANCE + 1e-6
      ? [{ openingId: o.id, top: mm(top) }]
      : [];
  });
}

/** The opening fitted to its wall on this floor (unchanged when it fits). */
export function fitOpening<T extends Opening>(floor: Floor, opening: T): T {
  const top = openingTop(floor, opening);
  if (!Number.isFinite(top)) return opening;
  const fit = fitUnder(opening, top);
  return fit.height === opening.height && fit.sillHeight === opening.sillHeight
    ? opening
    : { ...opening, ...fit };
}
