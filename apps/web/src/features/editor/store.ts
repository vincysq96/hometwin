import {
  canRedo,
  canUndo,
  collidingIds,
  createHistory,
  execute,
  redo,
  sealMerge,
  undo,
  type Command,
  type History,
  type IdGenerator,
} from '@hometwin/editor-core';
import type { HomeScene } from '@hometwin/scene-schema';
import { createStore, type StoreApi } from 'zustand/vanilla';

export type Selection =
  | { kind: 'furniture'; id: string }
  | { kind: 'wall'; id: string }
  | { kind: 'opening'; id: string }
  | { kind: 'room'; id: string }
  | null;

export type SaveState = 'saved' | 'dirty' | 'saving' | 'conflict' | 'error';
export type Tool = 'select' | 'wall';
export type ViewMode = 'split' | 'plan' | '3d';
export type CameraMode = 'orbit' | 'top' | 'walk';

/** What the server has (versions + the exact documents last saved), used by autosave. */
export interface Persisted {
  homeId: string;
  variantId: string;
  geometryVersion: number;
  variantVersion: number;
  geometry: HomeScene['geometry'];
  layout: HomeScene['variant'];
}

export interface EditorState {
  history: History;
  selection: Selection;
  tool: Tool;
  view: ViewMode;
  camera: CameraMode;
  gridStep: number;
  snapToWalls: boolean;
  floorId: string;
  persisted: Persisted;
  saveState: SaveState;
  /** Last user-facing message (rejected command, save error). */
  message: string | undefined;
  collisions: Set<string>;

  dispatch: (command: Command) => boolean;
  undo: () => void;
  redo: () => void;
  endGesture: () => void;
  select: (selection: Selection) => void;
  setTool: (tool: Tool) => void;
  setView: (view: ViewMode) => void;
  setCamera: (camera: CameraMode) => void;
  setGridStep: (step: number) => void;
  setSnapToWalls: (on: boolean) => void;
  dismissMessage: () => void;
  /** Called by the persistence layer. */
  setSaveState: (state: SaveState, message?: string) => void;
  markPersisted: (p: Partial<Persisted>) => void;
  /** Replace everything with server state (initial load, conflict resolution, variant switch). */
  load: (scene: HomeScene, persisted: Persisted) => void;
}

export type EditorStore = StoreApi<EditorState>;

export const present = (s: EditorState): HomeScene => s.history.present;
export const isDirty = (s: EditorState): boolean =>
  s.history.present.geometry !== s.persisted.geometry ||
  s.history.present.variant !== s.persisted.layout;
export const selectCanUndo = (s: EditorState): boolean => canUndo(s.history);
export const selectCanRedo = (s: EditorState): boolean => canRedo(s.history);

function selectionExists(scene: HomeScene, sel: Selection): boolean {
  if (!sel) return true;
  if (sel.kind === 'furniture') return scene.variant.furniture.some((f) => f.id === sel.id);
  return scene.geometry.floors.some((f) =>
    sel.kind === 'wall'
      ? f.walls.some((w) => w.id === sel.id)
      : sel.kind === 'opening'
        ? f.openings.some((o) => o.id === sel.id)
        : f.rooms.some((r) => r.id === sel.id),
  );
}

export function createEditorStore(
  scene: HomeScene,
  persisted: Persisted,
  ids: IdGenerator,
): EditorStore {
  return createStore<EditorState>()((set, get) => {
    const afterChange = (history: History) => {
      const s = get();
      const selection = selectionExists(history.present, s.selection) ? s.selection : null;
      const dirty =
        history.present.geometry !== s.persisted.geometry ||
        history.present.variant !== s.persisted.layout;
      set({
        history,
        selection,
        collisions: collidingIds(history.present),
        saveState:
          s.saveState === 'conflict'
            ? 'conflict'
            : dirty
              ? 'dirty'
              : s.saveState === 'saving'
                ? 'saving'
                : 'saved',
        message: undefined,
      });
    };

    return {
      history: createHistory(scene),
      selection: null,
      tool: 'select',
      view: 'split',
      camera: 'orbit',
      gridStep: 0.05,
      snapToWalls: true,
      floorId: scene.geometry.floors[0].id,
      persisted,
      saveState: 'saved',
      message: undefined,
      collisions: collidingIds(scene),

      dispatch(command) {
        const result = execute(get().history, command, { ids });
        if (!result.ok) {
          set({ message: result.issues?.[0]?.message ?? result.error });
          return false;
        }
        if (result.history !== get().history) afterChange(result.history);
        return true;
      },
      undo: () => {
        afterChange(undo(get().history));
      },
      redo: () => {
        afterChange(redo(get().history));
      },
      endGesture: () => {
        set({ history: sealMerge(get().history) });
      },
      select: (selection) => {
        set({ selection });
      },
      setTool: (tool) => {
        set({ tool });
      },
      setView: (view) => {
        set({ view });
      },
      setCamera: (camera) => {
        set({ camera });
      },
      setGridStep: (gridStep) => {
        set({ gridStep });
      },
      setSnapToWalls: (snapToWalls) => {
        set({ snapToWalls });
      },
      dismissMessage: () => {
        set({ message: undefined });
      },
      setSaveState: (saveState, message) => {
        set({ saveState, message });
      },
      markPersisted: (p) => {
        const persistedNext = { ...get().persisted, ...p };
        const s = get();
        const dirty =
          s.history.present.geometry !== persistedNext.geometry ||
          s.history.present.variant !== persistedNext.layout;
        set({ persisted: persistedNext, saveState: dirty ? 'dirty' : 'saved' });
      },
      load: (next, p) => {
        set({
          history: createHistory(next),
          persisted: p,
          selection: null,
          saveState: 'saved',
          message: undefined,
          collisions: collidingIds(next),
          floorId: next.geometry.floors[0].id,
        });
      },
    };
  });
}
