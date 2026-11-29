import type { CatalogAsset } from '@hometwin/catalog';
import {
  addFurniture,
  addRectRoom,
  counterIds,
  createHistory,
  execute,
  findCollisions,
} from '@hometwin/editor-core';
import type { HomeScene, Wall } from '@hometwin/scene-schema';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { configureApiClient, setCsrfToken } from '../../lib/api';
import { assetUrl, fetchCatalog } from './catalog';
import { placementFor } from './CatalogPanel';
import { httpSceneApi } from './persistence';
import { itemBox, modelScale, wallBoxes } from './scene3d-math';
import { blankScene } from './testing';

describe('scene3d maths', () => {
  const wall: Wall = {
    id: 'w',
    start: { x: 0, z: 0 },
    end: { x: 4, z: 0 },
    thickness: 0.2,
    height: 2.5,
  };

  it('turns wall pieces into oriented boxes at the floor elevation', () => {
    const boxes = wallBoxes(
      wall,
      [{ id: 'o', wallId: 'w', kind: 'window', offset: 1, width: 1, height: 1, sillHeight: 1 }],
      3,
    );
    expect(boxes).toHaveLength(4);
    expect(boxes[0]).toEqual({
      key: 'w-0',
      position: [0.5, 4.25, 0],
      rotationY: -0,
      size: [1, 2.5, 0.2],
    });
    expect(boxes[1]?.position[1]).toBe(3.5); // below the sill: 3 + 1/2
  });

  it('scales models to item dimensions and scale factors', () => {
    const item = { dimensions: { x: 2, y: 1, z: 1 }, scale: { x: 1.5, y: 1, z: 1 } };
    expect(modelScale(item, { dimensions: { x: 1, y: 1, z: 1 } })).toEqual([3, 1, 1]);
    expect(modelScale(item, undefined)).toEqual([1.5, 1, 1]);
    expect(itemBox(item)).toEqual({ size: [3, 1, 1], y: 0.5 });
  });
});

describe('catalogue helpers', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fetches and validates catalog.json', async () => {
    const ok = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ version: 1, generatedAt: 'x', assets: [], materials: [], styles: [] }),
        ),
      ),
    );
    await expect(fetchCatalog(ok as unknown as typeof fetch)).resolves.toMatchObject({
      version: 1,
    });
    expect(ok).toHaveBeenCalledWith('/catalog/catalog.json');
    const missing = vi.fn(() => Promise.resolve(new Response('', { status: 404 })));
    await expect(fetchCatalog(missing as unknown as typeof fetch)).rejects.toThrow(/404/);
    const bad = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ version: 9 }))));
    await expect(fetchCatalog(bad as unknown as typeof fetch)).rejects.toThrow(/Invalid catalog/);
    expect(assetUrl('a/lod0.glb')).toBe('/catalog/a/lod0.glb');
  });

  it('places new furniture inside the target room without collisions', () => {
    const ids = counterIds();
    let h = createHistory(blankScene());
    const room = (name: string, x: number) =>
      addRectRoom({
        floorId: 'f0',
        name,
        type: 'living',
        origin: { x, z: 0 },
        width: 3,
        depth: 3,
        height: 2.7,
      });
    for (const cmd of [room('A', 0), room('B', 5)]) {
      const r = execute(h, cmd, { ids });
      if (r.ok) h = r.history;
    }
    const asset = { id: 'chair', dimensions: { x: 0.5, y: 1, z: 0.5 } } as CatalogAsset;
    const roomB = h.present.geometry.floors[0].rooms[1]?.id;
    expect(placementFor(h.present, 'f0', asset, roomB)).toEqual({ x: 6.5, z: 1.5 });
    // occupy the centre: the next one is nudged away and does not collide
    const r = execute(
      h,
      addFurniture({
        assetId: 'chair',
        floorId: 'f0',
        position: { x: 1.5, y: 0, z: 1.5 },
        dimensions: asset.dimensions,
      }),
      { ids },
    );
    if (r.ok) h = r.history;
    const p = placementFor(h.present, 'f0', asset);
    expect(p).not.toEqual({ x: 1.5, z: 1.5 });
    const probe: HomeScene = {
      ...h.present,
      variant: {
        ...h.present.variant,
        furniture: [
          ...h.present.variant.furniture,
          {
            id: 'n',
            assetId: 'chair',
            floorId: 'f0',
            position: { x: p.x, y: 0, z: p.z },
            rotationY: 0,
            scale: { x: 1, y: 1, z: 1 },
            dimensions: asset.dimensions,
          },
        ],
      },
    };
    expect(findCollisions(probe)).toEqual([]);
    expect(placementFor(blankScene(), 'f0', asset)).toEqual({ x: 0, z: 0 });
  });
});

describe('httpSceneApi (real request shapes)', () => {
  const requests: Request[] = [];
  beforeAll(() => {
    configureApiClient();
    setCsrfToken('tok');
  });
  afterEach(() => {
    requests.length = 0;
    vi.unstubAllGlobals();
  });

  function serve(body: unknown, status = 200) {
    requests.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((req: Request) => {
        requests.push(req);
        return Promise.resolve(
          new Response(JSON.stringify(body), {
            status,
            headers: {
              'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json',
            },
          }),
        );
      }),
    );
  }

  it('loads geometry, variants and a variant', async () => {
    serve({ geometry: { a: 1 }, version: 3 });
    await expect(httpSceneApi.loadGeometry('h1')).resolves.toEqual({
      geometry: { a: 1 },
      version: 3,
    });
    expect(new URL(requests[0]?.url ?? '').pathname).toBe('/api/v1/homes/h1/geometry');
    serve([{ id: 'v1', name: 'O', version: 1, furnitureCount: 0, updatedAt: 'x' }]);
    expect(await httpSceneApi.listVariants('h1')).toHaveLength(1);
    serve({ id: 'v1', homeId: 'h1', name: 'O', version: 2, layout: { b: 1 }, updatedAt: 'x' });
    expect(await httpSceneApi.loadVariant('v1')).toEqual({
      layout: { b: 1 },
      version: 2,
      homeId: 'h1',
      name: 'O',
    });
  });

  it('writes with If-Match and the CSRF token', async () => {
    serve({ geometry: {}, version: 4, repairedVariants: 0 });
    await httpSceneApi.saveGeometry('h1', blankScene().geometry, 3);
    expect(requests[0]?.method).toBe('PUT');
    expect(requests[0]?.headers.get('If-Match')).toBe('"3"');
    expect(requests[0]?.headers.get('X-CSRF-Token')).toBe('tok');
    serve({ id: 'v1', homeId: 'h1', name: 'O', version: 5, layout: {}, updatedAt: 'x' });
    await expect(httpSceneApi.saveLayout('v1', blankScene().variant, 4)).resolves.toEqual({
      version: 5,
    });
    expect(requests[0]?.method).toBe('PATCH');
    expect(await requests[0]?.clone().json()).toEqual({ layout: blankScene().variant });
    serve({ id: 'v9', homeId: 'h1', name: 'Copy', version: 1, layout: {}, updatedAt: 'x' }, 201);
    await expect(httpSceneApi.createVariant('h1', 'Copy', 'v1')).resolves.toEqual({ id: 'v9' });
    expect(await requests[0]?.clone().json()).toEqual({ name: 'Copy', copyFrom: 'v1' });
  });

  it('surfaces 412 as ApiError with the status', async () => {
    serve(
      { type: 'urn:hometwin:problem:version-conflict', title: 'Precondition Failed', status: 412 },
      412,
    );
    await expect(httpSceneApi.saveGeometry('h1', blankScene().geometry, 1)).rejects.toMatchObject({
      status: 412,
    });
  });
});
