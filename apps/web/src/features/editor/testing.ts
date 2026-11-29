// Test helpers shared by editor unit/component tests (not imported by production code).
import { composeScene, counterIds, emptyGeometry, emptyVariant } from '@hometwin/editor-core';
import type { HomeScene } from '@hometwin/scene-schema';
import { ApiError } from '../../lib/api';
import type { SceneApi } from './persistence';
import { createEditorStore, type Persisted } from './store';

export function blankScene(): HomeScene {
  return composeScene(emptyGeometry('f0'), emptyVariant());
}

export function makeStore(scene: HomeScene = blankScene()) {
  const persisted: Persisted = {
    homeId: 'h1',
    variantId: 'v1',
    geometryVersion: 1,
    variantVersion: 1,
    geometry: scene.geometry,
    layout: scene.variant,
  };
  return createEditorStore(scene, persisted, counterIds('t'));
}

/** In-memory server with versions and 412 on stale writes. */
export class FakeSceneApi implements SceneApi {
  geometry: { doc: unknown; version: number };
  variants = new Map<string, { layout: unknown; version: number; name: string }>();
  calls: string[] = [];
  failNext: Error | undefined;

  constructor(scene: HomeScene = blankScene()) {
    this.geometry = { doc: scene.geometry, version: 1 };
    this.variants.set('v1', { layout: scene.variant, version: 1, name: 'Original' });
  }

  private maybeFail(): void {
    if (this.failNext) {
      const e = this.failNext;
      this.failNext = undefined;
      throw e;
    }
  }

  loadGeometry() {
    this.calls.push('loadGeometry');
    return Promise.resolve({ geometry: this.geometry.doc, version: this.geometry.version });
  }

  loadVariant(id: string) {
    this.calls.push(`loadVariant:${id}`);
    const v = this.variants.get(id);
    if (!v) return Promise.reject(new ApiError(404, { title: 'Not Found' }));
    return Promise.resolve({ layout: v.layout, version: v.version, homeId: 'h1', name: v.name });
  }

  listVariants() {
    return Promise.resolve(
      [...this.variants].map(([id, v]) => ({
        id,
        name: v.name,
        version: v.version,
        furnitureCount: 0,
        updatedAt: '2026-01-01T00:00:00Z',
      })),
    );
  }

  saveGeometry(_home: string, geometry: HomeScene['geometry'], version: number) {
    this.calls.push(`saveGeometry@${version}`);
    this.maybeFail();
    if (version !== this.geometry.version)
      return Promise.reject(new ApiError(412, { title: 'Precondition Failed' }));
    this.geometry = { doc: structuredClone(geometry), version: version + 1 };
    return Promise.resolve({ version: this.geometry.version });
  }

  saveLayout(id: string, layout: HomeScene['variant'], version: number) {
    this.calls.push(`saveLayout@${version}`);
    this.maybeFail();
    const v = this.variants.get(id);
    if (!v || version !== v.version)
      return Promise.reject(new ApiError(412, { title: 'Precondition Failed' }));
    this.variants.set(id, { ...v, layout: structuredClone(layout), version: version + 1 });
    return Promise.resolve({ version: version + 1 });
  }

  createVariant(_home: string, name: string, copyFrom?: string) {
    const id = `v${this.variants.size + 1}`;
    const layout = copyFrom ? this.variants.get(copyFrom)?.layout : emptyVariant();
    this.variants.set(id, { layout: structuredClone(layout), version: 1, name });
    return Promise.resolve({ id });
  }
}
