import {
  getReconstruction,
  startReconstruction,
  uploadPhoto,
  type PhotoOut,
  type ReconstructionOut,
} from '@hometwin/api-client';
import type { DetectedPiece } from '@hometwin/editor-core';
import type { RoomType } from '@hometwin/scene-schema';
import { unwrap } from '../../lib/api';

/** One proposed dimension as returned by the worker (ADR 0013). */
export interface ProposedDimension {
  value: number;
  source: 'text' | 'photos' | 'photos+text-scale' | 'photos+assumed-scale' | 'default';
  confidence: number;
}

export interface RoomProposal {
  ref: string;
  name: string;
  type: RoomType;
  width: ProposedDimension;
  depth: ProposedDimension;
  height: ProposedDimension;
  cameraHeight: number | null;
  warnings: string[];
  photos: { photoId: string; ok: boolean; error?: string }[];
  /** Furniture found in the photos (empty when not requested or none found). */
  furniture: DetectedPiece[];
}

export interface RoomRequest {
  ref: string;
  name: string;
  type: RoomType;
  width?: number;
  depth?: number;
  height?: number;
  photoIds: string[];
  detectFurniture?: boolean;
}

/** Injected so components are testable without a server. */
export interface ReconstructionApi {
  uploadPhoto(homeId: string, file: File, roomRef: string): Promise<PhotoOut>;
  start(homeId: string, rooms: RoomRequest[]): Promise<ReconstructionOut>;
  get(jobId: string): Promise<ReconstructionOut>;
}

export const httpReconstructionApi: ReconstructionApi = {
  async uploadPhoto(homeId, file, roomRef) {
    return unwrap(
      await uploadPhoto({ path: { home_id: homeId }, body: { file, roomId: roomRef } }),
    );
  },
  async start(homeId, rooms) {
    return unwrap(await startReconstruction({ path: { home_id: homeId }, body: { rooms } }));
  },
  async get(jobId) {
    return unwrap(await getReconstruction({ path: { job_id: jobId } }));
  },
};

const DIM_SOURCES = new Set([
  'text',
  'photos',
  'photos+text-scale',
  'photos+assumed-scale',
  'default',
]);

function dimension(v: unknown): ProposedDimension {
  const d = v as Partial<ProposedDimension> | null;
  if (
    !d ||
    typeof d.value !== 'number' ||
    !(d.value > 0 && d.value < 100) ||
    !DIM_SOURCES.has(String(d.source))
  ) {
    throw new Error('Invalid dimension in reconstruction result');
  }
  return {
    value: d.value,
    source: d.source as ProposedDimension['source'],
    confidence: typeof d.confidence === 'number' ? Math.min(1, Math.max(0, d.confidence)) : 0,
  };
}

const finite = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

function piece(v: unknown): DetectedPiece {
  const p = v as Record<string, unknown> | null;
  const pos = p?.['position'];
  const size = p?.['size'] as Record<string, unknown> | undefined;
  if (
    !p ||
    typeof p['category'] !== 'string' ||
    !/^[a-z-]{1,40}$/.test(p['category']) ||
    !Array.isArray(pos) ||
    pos.length !== 2 ||
    !finite(pos[0], 0, 100) ||
    !finite(pos[1], 0, 100) ||
    !finite(p['rotationY'], -7, 7) ||
    !size ||
    !finite(size['width'], 0.01, 20) ||
    !finite(size['depth'], 0.01, 20) ||
    !finite(size['height'], 0.01, 20)
  ) {
    throw new Error('Invalid furniture in reconstruction result');
  }
  return {
    category: p['category'],
    position: [pos[0], pos[1]],
    rotationY: p['rotationY'],
    size: { width: size['width'], depth: size['depth'], height: size['height'] },
    confidence: finite(p['confidence'], 0, 1) ? p['confidence'] : 0,
    photoId: String(p['photoId']),
  };
}

/** Validates the worker's result before the UI uses it (never trust the network). */
export function parseProposals(result: unknown): RoomProposal[] {
  const rooms = (result as { rooms?: unknown } | null)?.rooms;
  if (!Array.isArray(rooms)) throw new Error('Invalid reconstruction result');
  return rooms.map((r: Record<string, unknown>) => ({
    ref: String(r['ref']),
    name: String(r['name']).slice(0, 120),
    type: (r['type'] as RoomType | undefined) ?? 'other',
    width: dimension(r['width']),
    depth: dimension(r['depth']),
    height: dimension(r['height']),
    cameraHeight: typeof r['cameraHeight'] === 'number' ? r['cameraHeight'] : null,
    warnings: Array.isArray(r['warnings']) ? (r['warnings'] as unknown[]).map(String) : [],
    photos: Array.isArray(r['photos'])
      ? (r['photos'] as Record<string, unknown>[]).map((p) => ({
          photoId: String(p['photoId']),
          ok: p['ok'] === true,
          ...(typeof p['error'] === 'string' ? { error: p['error'] } : {}),
        }))
      : [],
    furniture: Array.isArray(r['furniture']) ? (r['furniture'] as unknown[]).map(piece) : [],
  }));
}
