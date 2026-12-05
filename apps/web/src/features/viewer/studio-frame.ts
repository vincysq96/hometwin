import type { Floor, HomeGeometry } from '@hometwin/scene-schema';
import { Vector3 } from 'three';
import { floorBounds } from './walls';

export type CameraPreset = 'isometric' | 'perspective';

/** Slab under every upper floor and the plinth under the lowest one, in metres (ADR 0018). */
export const SLAB = 0.25;
export const PLINTH = 0.4;

/**
 * What a studio view shows: the active floor (default: the top one) and the floors below it,
 * the point the camera looks at (just above the active floor), the framing radius and the
 * height of the studio floor (under the plinth).
 */
export function studioFrame(geometry: HomeGeometry, floorId?: string) {
  const top = geometry.floors.reduce((a, b) => (b.elevation > a.elevation ? b : a));
  const active: Floor = geometry.floors.find((f) => f.id === floorId) ?? top;
  const floors = geometry.floors.filter((f) => f.elevation <= active.elevation + 1e-6);
  const { center: c, radius } = floorBounds(geometry);
  const lowest = Math.min(...geometry.floors.map((f) => f.elevation));
  return {
    active,
    floors,
    center: [c[0], active.elevation + 0.6, c[2]] as [number, number, number],
    radius,
    lowest,
    groundY: lowest - PLINTH,
  };
}

/** Camera pose for a preset, framing a sphere of `radius` around `center`. */
export function presetPose(
  preset: CameraPreset,
  center: [number, number, number],
  radius: number,
): { fov: number; position: [number, number, number]; target: [number, number, number] } {
  const fov = preset === 'isometric' ? 24 : 45;
  // Isometric-like: about 35° above the horizon, 45° around; perspective: steep three-quarter.
  const dir =
    preset === 'isometric'
      ? new Vector3(1, 0.98, 1).normalize()
      : new Vector3(0.45, 1.6, 1).normalize();
  const distance = (radius * 1.08) / Math.sin(((fov / 2) * Math.PI) / 180);
  const p = dir.multiplyScalar(distance);
  return {
    fov,
    position: [center[0] + p.x, center[1] + p.y, center[2] + p.z],
    target: center,
  };
}
