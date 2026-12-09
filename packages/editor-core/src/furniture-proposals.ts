import type { RoomType } from '@hometwin/scene-schema';
import { addFurniture, addRectRoom, type Command } from './commands';
import type { P2 } from './geometry';

/** A piece proposed by the reconstruction worker (stage 4, ADR 0013), in room coordinates. */
export interface DetectedPiece {
  category: string;
  /** Metres from the room's north-west corner: [east, south]. */
  position: [number, number];
  rotationY: number;
  size: { width: number; depth: number; height: number };
  confidence: number;
  photoId: string;
}

export interface AssetLike {
  id: string;
  name: string;
  category: string;
  dimensions: { x: number; y: number; z: number };
  /** Mounting height above the floor (wall units, radiators, televisions; M10). */
  elevation?: number;
  names?: { it?: string };
}

/**
 * Catalogue models of the detected category, best first: the closest width and height to what
 * was measured on the photo (log-ratio distance, so 2× too big and 2× too small weigh the same).
 */
export function rankAssets<A extends AssetLike>(
  assets: readonly A[],
  piece: Pick<DetectedPiece, 'category' | 'size'>,
): A[] {
  const cost = (a: A) =>
    Math.abs(Math.log(a.dimensions.x / piece.size.width)) +
    0.5 * Math.abs(Math.log(a.dimensions.y / piece.size.height));
  return assets
    .filter((a) => a.category === piece.category)
    .map((a) => ({ a, c: cost(a) }))
    .sort((x, y) => x.c - y.c || x.a.id.localeCompare(y.a.id))
    .map(({ a }) => a);
}

export interface AcceptedPiece {
  piece: DetectedPiece;
  asset: AssetLike;
}

export interface RoomWithFurnitureSpec {
  floorId: string;
  name: string;
  type: RoomType;
  origin: P2;
  /** Dimensions the user confirmed. */
  width: number;
  depth: number;
  height: number;
  /** Dimensions the worker proposed: positions are rescaled to the confirmed ones. */
  proposed: { width: number; depth: number };
  confidence: number;
  pieces: readonly AcceptedPiece[];
}

/** Where a piece goes once the user has corrected the room size: same relative position,
 *  kept inside the walls with its rotated footprint. */
export function placeInRoom(
  piece: DetectedPiece,
  asset: AssetLike,
  room: { width: number; depth: number },
  proposed: { width: number; depth: number },
): { x: number; z: number } {
  const sx = proposed.width > 0 ? room.width / proposed.width : 1;
  const sz = proposed.depth > 0 ? room.depth / proposed.depth : 1;
  const c = Math.abs(Math.cos(piece.rotationY));
  const s = Math.abs(Math.sin(piece.rotationY));
  const hx = (c * asset.dimensions.x + s * asset.dimensions.z) / 2;
  const hz = (s * asset.dimensions.x + c * asset.dimensions.z) / 2;
  const clamp = (v: number, half: number, len: number) =>
    half * 2 >= len ? len / 2 : Math.min(Math.max(v, half), len - half);
  return {
    x: clamp(piece.position[0] * sx, hx, room.width),
    z: clamp(piece.position[1] * sz, hz, room.depth),
  };
}

/**
 * One undoable command: the room from the photos plus every piece the user accepted, each
 * marked as an AI proposal the user reviewed (provenance "ai", reviewed true).
 */
export function addRoomWithFurniture(spec: RoomWithFurnitureSpec): Command {
  const n = spec.pieces.length;
  return {
    label: n ? `Add ${spec.name} with ${n} piece${n === 1 ? '' : 's'}` : `Add room ${spec.name}`,
    run(scene, ctx) {
      let roomId = '';
      let next = addRectRoom(
        {
          floorId: spec.floorId,
          name: spec.name,
          type: spec.type,
          origin: spec.origin,
          width: spec.width,
          depth: spec.depth,
          height: spec.height,
          source: 'ai',
          confidence: spec.confidence,
        },
        (ids) => (roomId = ids.roomId),
      ).run(scene, ctx);
      for (const { piece, asset } of spec.pieces) {
        const p = placeInRoom(piece, asset, spec, spec.proposed);
        next = addFurniture({
          assetId: asset.id,
          floorId: spec.floorId,
          roomId,
          label: asset.name,
          position: { x: spec.origin.x + p.x, y: asset.elevation ?? 0, z: spec.origin.z + p.z },
          rotationY: piece.rotationY,
          dimensions: asset.dimensions,
          provenance: { source: 'ai', confidence: piece.confidence, reviewed: true },
        }).run(next, ctx);
      }
      return next;
    },
  };
}
