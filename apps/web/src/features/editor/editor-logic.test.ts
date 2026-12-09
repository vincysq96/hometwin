import { addFurniture, addRectRoom, addWall } from '@hometwin/editor-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import {
  loadScene,
  overwriteServer,
  reloadFromServer,
  saveNow,
  startAutosave,
} from './persistence';
import { actionForKey, isTypingTarget, runAction, type KeyLike } from './shortcuts';
import { isDirty, selectCanRedo, selectCanUndo } from './store';
import { blankScene, FakeSceneApi, makeStore } from './testing';
import {
  clientToWorld,
  fitView,
  formatMetres,
  pan,
  toDegrees,
  toRadians,
  zoomAt,
} from './viewport';

const room = addRectRoom({
  floorId: 'f0',
  name: 'Living',
  type: 'living',
  origin: { x: 0, z: 0 },
  width: 5,
  depth: 4,
  height: 2.7,
});
const sofa = (x = 2, z = 2) =>
  addFurniture({
    assetId: 'sofa',
    floorId: 'f0',
    position: { x, y: 0, z },
    dimensions: { x: 2, y: 0.8, z: 0.9 },
  });

describe('editor store', () => {
  it('dispatch updates history, dirty state and undo availability', () => {
    const store = makeStore();
    expect(store.getState().saveState).toBe('saved');
    expect(store.getState().dispatch(room)).toBe(true);
    const s = store.getState();
    expect(s.history.present.geometry.floors[0].rooms).toHaveLength(1);
    expect(s.saveState).toBe('dirty');
    expect(isDirty(s)).toBe(true);
    expect(selectCanUndo(s)).toBe(true);
    s.undo();
    expect(store.getState().saveState).toBe('saved');
    expect(selectCanRedo(store.getState())).toBe(true);
    store.getState().redo();
    expect(store.getState().history.present.geometry.floors[0].rooms).toHaveLength(1);
  });

  it('rejected commands leave state untouched and expose a message', () => {
    const store = makeStore();
    const before = store.getState().history;
    expect(store.getState().dispatch(addWall('nope', { x: 0, z: 0 }, { x: 1, z: 0 }))).toBe(false);
    expect(store.getState().history).toBe(before);
    expect(store.getState().message).toMatch(/Unknown floor/);
    store.getState().dismissMessage();
    expect(store.getState().message).toBeUndefined();
  });

  it('drops a selection whose target disappears (undo of creation)', () => {
    const store = makeStore();
    store.getState().dispatch(room);
    let id = '';
    store.getState().dispatch(
      addFurniture(
        {
          assetId: 'a',
          floorId: 'f0',
          position: { x: 1, y: 0, z: 1 },
          dimensions: { x: 1, y: 1, z: 1 },
        },
        (i) => (id = i),
      ),
    );
    store.getState().select({ kind: 'furniture', id });
    store.getState().undo();
    expect(store.getState().selection).toBeNull();
  });

  it('tracks collisions after every change', () => {
    const store = makeStore();
    store.getState().dispatch(room);
    store.getState().dispatch(sofa(2, 2));
    store.getState().dispatch(sofa(2.5, 2.2));
    expect(store.getState().collisions.size).toBe(2);
  });

  it('simple setters', () => {
    const s = makeStore().getState();
    s.setTool('wall');
    s.setView('plan');
    s.setCamera('walk');
    s.setGridStep(0.1);
    s.setSnapToWalls(false);
    s.endGesture();
  });
});

describe('persistence', () => {
  it('loadScene validates server documents', async () => {
    const api = new FakeSceneApi();
    const { scene, persisted, variants } = await loadScene(api, 'h1');
    expect(scene.geometry.floors[0].id).toBe('f0');
    expect(persisted).toMatchObject({ variantId: 'v1', geometryVersion: 1, variantVersion: 1 });
    expect(variants).toHaveLength(1);
    api.geometry.doc = { schemaVersion: 1, floors: 'broken' };
    await expect(loadScene(api, 'h1')).rejects.toThrow(/geometry is invalid/);
    api.geometry.doc = blankScene().geometry;
    api.variants.set('v1', {
      layout: { schemaVersion: 1, furniture: [{ id: 'x' }], materials: [] },
      version: 1,
      name: 'O',
    });
    await expect(loadScene(api, 'h1')).rejects.toThrow(/layout is invalid/);
    api.variants.clear();
    await expect(loadScene(api, 'h1')).rejects.toThrow(/no variant/);
  });

  it('saves only what changed, geometry first, and tracks versions', async () => {
    const api = new FakeSceneApi();
    const store = makeStore();
    await saveNow(store, api);
    expect(api.calls).toEqual([]);
    store.getState().dispatch(room);
    await saveNow(store, api);
    expect(api.calls).toEqual(['saveGeometry@1']);
    expect(store.getState().saveState).toBe('saved');
    expect(store.getState().persisted.geometryVersion).toBe(2);
    store.getState().dispatch(sofa());
    await saveNow(store, api);
    expect(api.calls.at(-1)).toBe('saveLayout@1');
    expect(store.getState().persisted.variantVersion).toBe(2);
    expect(isDirty(store.getState())).toBe(false);
  });

  it('an edit during a save is saved after it, with the new version (no self-conflict)', async () => {
    const api = new FakeSceneApi();
    const store = makeStore();
    const sent: number[] = [];
    const held: (() => void)[] = [];
    const save = api.saveGeometry.bind(api);
    api.saveGeometry = (home, geometry, version) => {
      sent.push(version);
      return new Promise((resolve, reject) => {
        held.push(() => {
          save(home, geometry, version).then(resolve, reject);
        });
      });
    };
    store.getState().dispatch(room);
    const first = saveNow(store, api);
    store.getState().dispatch(addWall('f0', { x: 0, z: 6 }, { x: 3, z: 6 }));
    const second = saveNow(store, api); // e.g. the autosave timer or leaving the page
    await Promise.resolve();
    expect(sent).toEqual([1]); // the second waits for the first
    held.shift()?.();
    await first;
    await vi.waitFor(() => {
      expect(sent).toEqual([1, 2]);
    });
    held.shift()?.();
    await second;
    expect(api.calls).toEqual(['saveGeometry@1', 'saveGeometry@2']);
    expect(store.getState().saveState).toBe('saved');
    expect(isDirty(store.getState())).toBe(false);
  });

  it('a 412 enters conflict; reload discards local edits, overwrite wins', async () => {
    const api = new FakeSceneApi();
    const store = makeStore();
    api.geometry.version = 5; // someone else saved
    store.getState().dispatch(room);
    await saveNow(store, api);
    expect(store.getState().saveState).toBe('conflict');
    await saveNow(store, api); // no-op while in conflict
    expect(api.calls.filter((c) => c.startsWith('save'))).toHaveLength(1);

    await overwriteServer(store, api);
    expect(store.getState().saveState).toBe('saved');
    expect((api.geometry.doc as { floors: { rooms: unknown[] }[] }).floors[0]?.rooms).toHaveLength(
      1,
    );

    store.getState().dispatch(sofa());
    await reloadFromServer(store, api);
    expect(store.getState().history.present.variant.furniture).toEqual([]);
    expect(store.getState().saveState).toBe('saved');
  });

  it('other errors become an error state with a message', async () => {
    const api = new FakeSceneApi();
    const store = makeStore();
    store.getState().dispatch(room);
    api.failNext = new ApiError(500, { detail: 'boom' });
    await saveNow(store, api);
    expect(store.getState().saveState).toBe('error');
    expect(store.getState().message).toBe('boom');
  });

  describe('autosave', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('debounces bursts of edits into one save', async () => {
      const api = new FakeSceneApi();
      const store = makeStore();
      const stop = startAutosave(store, api, 1000);
      store.getState().dispatch(room);
      store.getState().dispatch(sofa(2, 2));
      store.getState().dispatch(sofa(4, 2));
      await vi.advanceTimersByTimeAsync(999);
      expect(api.calls).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(api.calls).toEqual(['saveGeometry@1', 'saveLayout@1']);
      store.getState().dispatch(sofa(1, 1));
      stop();
      await vi.advanceTimersByTimeAsync(2000);
      expect(api.calls).toHaveLength(2);
    });
  });
});

const key = (k: Partial<KeyLike> & { key: string }): KeyLike => ({
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...k,
});

describe('keyboard shortcuts', () => {
  it.each([
    [key({ key: 'z', ctrlKey: true }), 'undo'],
    [key({ key: 'Z', metaKey: true, shiftKey: true }), 'redo'],
    [key({ key: 'y', ctrlKey: true }), 'redo'],
    [key({ key: 'd', ctrlKey: true }), 'duplicate'],
    [key({ key: 'Delete' }), 'delete'],
    [key({ key: 'Backspace' }), 'delete'],
    [key({ key: 'Escape' }), 'deselect'],
    [key({ key: 'ArrowUp' }), 'nudge'],
    [key({ key: 'r' }), 'rotate'],
  ])('%j → %s', (e, type) => {
    expect(actionForKey(e)?.type).toBe(type);
  });

  it('ignores unrelated keys and modified letters', () => {
    expect(actionForKey(key({ key: 'q' }))).toBeUndefined();
    expect(actionForKey(key({ key: 'r', altKey: true }))).toBeUndefined();
    expect(actionForKey(key({ key: 'x', ctrlKey: true }))).toBeUndefined();
  });

  it('nudges, rotates, duplicates and deletes the selected furniture', () => {
    const store = makeStore();
    store.getState().dispatch(room);
    let id = '';
    store.getState().dispatch(
      addFurniture(
        {
          assetId: 'a',
          floorId: 'f0',
          position: { x: 2, y: 0, z: 2 },
          dimensions: { x: 1, y: 1, z: 0.5 },
        },
        (i) => (id = i),
      ),
    );
    const item = () => store.getState().history.present.variant.furniture.find((f) => f.id === id);
    expect(runAction(store.getState(), { type: 'nudge', dx: 1, dz: 0, fine: false })).toBe(false); // nothing selected
    store.getState().select({ kind: 'furniture', id });
    runAction(store.getState(), { type: 'nudge', dx: 1, dz: 0, fine: false });
    runAction(store.getState(), { type: 'nudge', dx: 0, dz: 1, fine: true });
    expect(item()?.position).toEqual({ x: 2.05, y: 0, z: 2.01 });
    runAction(store.getState(), { type: 'rotate', direction: 1 });
    expect(item()?.rotationY).toBeCloseTo(Math.PI / 12);
    runAction(store.getState(), { type: 'duplicate' });
    expect(store.getState().history.present.variant.furniture).toHaveLength(2);
    expect(store.getState().selection?.id).not.toBe(id);
    runAction(store.getState(), { type: 'delete' });
    expect(store.getState().history.present.variant.furniture).toHaveLength(1);
    runAction(store.getState(), { type: 'undo' });
    runAction(store.getState(), { type: 'redo' });
    runAction(store.getState(), { type: 'deselect' });
    expect(store.getState().selection).toBeNull();
    expect(runAction(store.getState(), { type: 'delete' })).toBe(false);
    expect(runAction(store.getState(), { type: 'duplicate' })).toBe(false);
    expect(runAction(store.getState(), { type: 'rotate', direction: -1 })).toBe(false);
  });

  it('deletes walls, openings and rooms through the same action', () => {
    const store = makeStore();
    store.getState().dispatch(room);
    const floor = () => store.getState().history.present.geometry.floors[0];
    store.getState().select({ kind: 'wall', id: floor().walls[0]?.id ?? '' });
    runAction(store.getState(), { type: 'delete' });
    expect(floor().walls).toHaveLength(3);
    store.getState().select({ kind: 'room', id: floor().rooms[0]?.id ?? '' });
    runAction(store.getState(), { type: 'delete' });
    expect(floor().rooms).toHaveLength(0);
  });

  it('detects typing targets', () => {
    expect(isTypingTarget(document.createElement('input'))).toBe(true);
    expect(isTypingTarget(document.createElement('div'))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe('viewport', () => {
  it('fits the plan with a margin and keeps the aspect ratio', () => {
    const store = makeStore();
    store.getState().dispatch(room);
    const v = fitView(store.getState().history.present, 'f0', 2, 1);
    expect(v.height).toBe(6);
    expect(v.width).toBe(12);
    expect(v.x + v.width / 2).toBe(2.5);
    expect(fitView(blankScene(), 'f0').width).toBe(12);
    expect(fitView(store.getState().history.present, 'f0', 0.5).width).toBe(7);
  });

  it('converts client to world coordinates with letterboxing', () => {
    const view = { x: 0, y: 0, width: 10, height: 10 };
    const rect = { left: 100, top: 50, width: 400, height: 200 }; // scale 20, offsetX 100
    expect(clientToWorld({ x: 300, y: 150 }, rect, view)).toEqual({ x: 5, z: 5 });
  });

  it('zooms around a point and pans', () => {
    const v = zoomAt({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, z: 5 }, 0.5);
    expect(v).toEqual({ x: 2.5, y: 2.5, width: 5, height: 5 });
    expect(zoomAt(v, { x: 0, z: 0 }, 0.0001).width).toBe(2);
    expect(pan(v, 1, -1)).toMatchObject({ x: 1.5, y: 3.5 });
  });

  it('formats', () => {
    expect(toDegrees(Math.PI / 2)).toBe(90);
    expect(toRadians(180)).toBeCloseTo(Math.PI);
    expect(formatMetres(3.456)).toBe('3.46 m');
  });
});
