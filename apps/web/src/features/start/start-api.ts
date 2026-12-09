import {
  createHome,
  features,
  getReconstruction,
  startPlanReading,
  uploadPhoto,
  type ReconstructionOut,
} from '@hometwin/api-client';
import { composeScene, emptyVariant, randomIds, type Command } from '@hometwin/editor-core';
import { validateGeometry } from '@hometwin/scene-schema';
import { unwrap } from '../../lib/api';
import { httpSceneApi, InvalidServerDocument, type SceneApi } from '../editor/persistence';

/** What the guided start needs from the server; injected so the wizard is testable. */
export interface StartApi {
  features(): Promise<{ planModel: boolean }>;
  createHome(name: string): Promise<{ id: string }>;
  uploadDrawing(homeId: string, file: File): Promise<{ id: string }>;
  readDrawing(homeId: string, photoId: string, useModel: boolean): Promise<ReconstructionOut>;
  job(jobId: string): Promise<ReconstructionOut>;
  scenes: SceneApi;
}

export const httpStartApi: StartApi = {
  async features() {
    return unwrap(await features());
  },
  async createHome(name) {
    return unwrap(await createHome({ body: { name } }));
  },
  async uploadDrawing(homeId, file) {
    return unwrap(await uploadPhoto({ path: { home_id: homeId }, body: { file, roomId: 'plan' } }));
  },
  async readDrawing(homeId, photoId, useModel) {
    return unwrap(
      await startPlanReading({ path: { home_id: homeId }, body: { photoId, useModel } }),
    );
  },
  async job(jobId) {
    return unwrap(await getReconstruction({ path: { job_id: jobId } }));
  },
  scenes: httpSceneApi,
};

/** Polls a job until it ends (the progress callback sees every state). */
export async function waitForJob(
  api: StartApi,
  job: ReconstructionOut,
  onProgress: (j: ReconstructionOut) => void,
  {
    intervalMs = 800,
    timeoutMs = 120_000,
    signal,
  }: { intervalMs?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<ReconstructionOut> {
  const started = Date.now();
  let current = job;
  onProgress(current);
  while (current.status === 'queued' || current.status === 'running') {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    if (Date.now() - started > timeoutMs) throw new Error('The drawing took too long to read');
    await new Promise((r) => setTimeout(r, intervalMs));
    current = await api.job(current.id);
    onProgress(current);
  }
  return current;
}

/** Builds on the home's first floor (a new home has exactly one) and saves the geometry. */
export async function buildHome(
  api: SceneApi,
  homeId: string,
  make: (floorId: string) => Command,
): Promise<void> {
  const g = await api.loadGeometry(homeId);
  const geometry = validateGeometry(g.geometry);
  if (!geometry.ok) throw new InvalidServerDocument('Server geometry is invalid');
  const floorId = geometry.value.floors.at(0)?.id;
  if (!floorId) throw new InvalidServerDocument('Home has no floor');
  const scene = make(floorId).run(composeScene(geometry.value, emptyVariant()), {
    ids: randomIds(),
  });
  await api.saveGeometry(homeId, scene.geometry, g.version);
}
