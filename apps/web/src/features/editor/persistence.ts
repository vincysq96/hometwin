import {
  createVariant,
  getGeometry,
  getVariant,
  listVariants,
  saveGeometry,
  updateVariant,
  type VariantSummary,
} from '@hometwin/api-client';
import { composeScene } from '@hometwin/editor-core';
import { validateGeometry, validateVariant, type HomeScene } from '@hometwin/scene-schema';
import { ApiError, unwrap } from '../../lib/api';
import type { EditorStore, Persisted } from './store';

/** The API surface the editor needs; injected so tests can use a fake. */
export interface SceneApi {
  loadGeometry(
    homeId: string,
    signal?: AbortSignal,
  ): Promise<{ geometry: unknown; version: number }>;
  loadVariant(
    variantId: string,
  ): Promise<{ layout: unknown; version: number; homeId: string; name: string }>;
  listVariants: (homeId: string) => Promise<VariantSummary[]>;
  saveGeometry(
    homeId: string,
    geometry: HomeScene['geometry'],
    version: number,
  ): Promise<{ version: number }>;
  saveLayout(
    variantId: string,
    layout: HomeScene['variant'],
    version: number,
  ): Promise<{ version: number }>;
  createVariant(homeId: string, name: string, copyFrom?: string): Promise<{ id: string }>;
}

export const httpSceneApi: SceneApi = {
  async loadGeometry(homeId, signal) {
    const r = unwrap(
      await getGeometry({ path: { home_id: homeId }, ...(signal ? { signal } : {}) }),
    );
    return { geometry: r.geometry, version: r.version };
  },
  async loadVariant(variantId) {
    const r = unwrap(await getVariant({ path: { variant_id: variantId } }));
    return { layout: r.layout, version: r.version, homeId: r.homeId, name: r.name };
  },
  async listVariants(homeId) {
    return unwrap(await listVariants({ path: { home_id: homeId } }));
  },
  async saveGeometry(homeId, geometry, version) {
    const r = unwrap(
      await saveGeometry({
        path: { home_id: homeId },
        body: geometry as unknown as Record<string, unknown>,
        headers: { 'If-Match': `"${version}"` },
      }),
    );
    return { version: r.version };
  },
  async saveLayout(variantId, layout, version) {
    const r = unwrap(
      await updateVariant({
        path: { variant_id: variantId },
        body: { layout: layout as unknown as Record<string, unknown> },
        headers: { 'If-Match': `"${version}"` },
      }),
    );
    return { version: r.version };
  },
  async createVariant(homeId, name, copyFrom) {
    const r = unwrap(
      await createVariant({
        path: { home_id: homeId },
        body: { name, copyFrom: copyFrom ?? null },
      }),
    );
    return { id: r.id };
  },
};

export class InvalidServerDocument extends Error {}

/** Loads and validates (never trust the network) the scene for a home and one of its variants. */
export async function loadScene(
  api: SceneApi,
  homeId: string,
  variantId?: string,
): Promise<{ scene: HomeScene; persisted: Persisted; variants: VariantSummary[] }> {
  const [g, variants] = await Promise.all([api.loadGeometry(homeId), api.listVariants(homeId)]);
  const chosen = variantId ?? variants[0]?.id;
  if (!chosen) throw new InvalidServerDocument('Home has no variant');
  const v = await api.loadVariant(chosen);
  const geometry = validateGeometry(g.geometry);
  if (!geometry.ok) throw new InvalidServerDocument('Server geometry is invalid');
  const layout = validateVariant(v.layout, geometry.value);
  if (!layout.ok) throw new InvalidServerDocument('Server layout is invalid');
  return {
    scene: composeScene(geometry.value, layout.value),
    persisted: {
      homeId,
      variantId: chosen,
      geometryVersion: g.version,
      variantVersion: v.version,
      geometry: geometry.value,
      layout: layout.value,
    },
    variants,
  };
}

/** The save in progress for each editor store: saves never overlap. */
const inFlight = new WeakMap<EditorStore, Promise<void>>();

/**
 * Saves what changed since the last save (geometry and/or layout), with optimistic concurrency.
 * A 412 puts the store in `conflict`: the user then chooses to reload or overwrite. A call made
 * while a save is in progress waits for it, then saves with the version it returned: an edit
 * during a save must not start a second request with the old version (it would get a 412).
 */
export async function saveNow(store: EditorStore, api: SceneApi, force = false): Promise<void> {
  const running = inFlight.get(store);
  if (running) {
    await running;
    return saveNow(store, api, force);
  }
  const save = saveOnce(store, api, force).finally(() => {
    inFlight.delete(store);
  });
  inFlight.set(store, save);
  return save;
}

async function saveOnce(store: EditorStore, api: SceneApi, force: boolean): Promise<void> {
  const s = store.getState();
  if (s.saveState === 'conflict' && !force) return;
  const scene = s.history.present;
  const { persisted } = s;
  const geometryChanged = force || scene.geometry !== persisted.geometry;
  const layoutChanged = force || scene.variant !== persisted.layout;
  if (!geometryChanged && !layoutChanged) return;
  s.setSaveState('saving');
  try {
    if (geometryChanged) {
      const r = await api.saveGeometry(persisted.homeId, scene.geometry, persisted.geometryVersion);
      store.getState().markPersisted({ geometry: scene.geometry, geometryVersion: r.version });
      store.getState().setSaveState('saving');
    }
    if (layoutChanged) {
      const r = await api.saveLayout(
        persisted.variantId,
        scene.variant,
        store.getState().persisted.variantVersion,
      );
      store.getState().markPersisted({ layout: scene.variant, variantVersion: r.version });
    } else {
      store.getState().markPersisted({});
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 412) {
      store.getState().setSaveState('conflict', 'This home was changed elsewhere.');
      return;
    }
    store.getState().setSaveState('error', err instanceof Error ? err.message : 'Save failed');
  }
}

/** Conflict resolution: discard local edits and take the server state. */
export async function reloadFromServer(store: EditorStore, api: SceneApi): Promise<void> {
  const { homeId, variantId } = store.getState().persisted;
  const { scene, persisted } = await loadScene(api, homeId, variantId);
  store.getState().load(scene, persisted);
}

/** Conflict resolution: keep local edits and write them over the server state. */
export async function overwriteServer(store: EditorStore, api: SceneApi): Promise<void> {
  const s = store.getState();
  const [g, v] = await Promise.all([
    api.loadGeometry(s.persisted.homeId),
    api.loadVariant(s.persisted.variantId),
  ]);
  store.setState({
    persisted: { ...s.persisted, geometryVersion: g.version, variantVersion: v.version },
    saveState: 'dirty',
  });
  await saveNow(store, api, true);
}

/** Debounced autosave: subscribes to the store and saves `delayMs` after the last change. */
export function startAutosave(store: EditorStore, api: SceneApi, delayMs = 1500): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unsubscribe = store.subscribe((state, prev) => {
    if (state.history === prev.history || state.saveState !== 'dirty') return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void saveNow(store, api), delayMs);
  });
  return () => {
    if (timer) clearTimeout(timer);
    unsubscribe();
  };
}
