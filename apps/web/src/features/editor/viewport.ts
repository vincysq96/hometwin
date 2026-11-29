import { bounds, type P2 } from '@hometwin/editor-core';
import type { HomeScene } from '@hometwin/scene-schema';

/** 2D plan viewport: world metres ↔ SVG user units (1 unit = 1 metre, Y of SVG = Z of world). */
export interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MIN_VIEW = 2;
export const MAX_VIEW = 200;

/** A view box framing everything on the floor, with a margin; a default 10 m square if empty. */
export function fitView(scene: HomeScene, floorId: string, aspect = 1, margin = 1): ViewBox {
  const floor = scene.geometry.floors.find((f) => f.id === floorId);
  const pts: P2[] = [
    ...(floor?.walls.flatMap((w) => [w.start, w.end]) ?? []),
    ...scene.variant.furniture
      .filter((f) => f.floorId === floorId)
      .map((f) => ({ x: f.position.x, z: f.position.z })),
  ];
  const b = bounds(pts) ?? { minX: 0, maxX: 10, minZ: 0, maxZ: 10 };
  let width = b.maxX - b.minX + 2 * margin;
  let height = b.maxZ - b.minZ + 2 * margin;
  if (width / height < aspect) width = height * aspect;
  else height = width / aspect;
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  return { x: cx - width / 2, y: cz - height / 2, width, height };
}

/** Converts client (pixel) coordinates to world coordinates for an SVG element of given size. */
export function clientToWorld(
  client: { x: number; y: number },
  rect: { left: number; top: number; width: number; height: number },
  view: ViewBox,
): P2 {
  // preserveAspectRatio="xMidYMid meet": uniform scale, centred.
  const scale = Math.min(rect.width / view.width, rect.height / view.height);
  const offsetX = (rect.width - view.width * scale) / 2;
  const offsetY = (rect.height - view.height * scale) / 2;
  return {
    x: view.x + (client.x - rect.left - offsetX) / scale,
    z: view.y + (client.y - rect.top - offsetY) / scale,
  };
}

/** Zooms around a world point (keeps it under the cursor). factor < 1 zooms in. */
export function zoomAt(view: ViewBox, at: P2, factor: number): ViewBox {
  const width = Math.min(MAX_VIEW, Math.max(MIN_VIEW, view.width * factor));
  const k = width / view.width;
  const height = view.height * k;
  return { x: at.x - (at.x - view.x) * k, y: at.z - (at.z - view.y) * k, width, height };
}

export function pan(view: ViewBox, dx: number, dz: number): ViewBox {
  return { ...view, x: view.x - dx, y: view.y - dz };
}

/** Degrees ↔ radians for the properties panel (yaw shown clockwise-positive from above). */
export const toDegrees = (rad: number): number => Math.round(((rad * 180) / Math.PI) * 10) / 10;
export const toRadians = (deg: number): number => (deg * Math.PI) / 180;

/** Formats a length for labels: "3.45 m". */
export const formatMetres = (v: number): string => `${v.toFixed(2)} m`;
