import {
  deleteFurniture,
  deleteOpening,
  deleteRoom,
  deleteWall,
  duplicateFurniture,
  moveFurniture,
  rotateFurniture,
  snapAngle,
} from '@hometwin/editor-core';
import type { EditorState } from './store';

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export type Action =
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'delete' }
  | { type: 'duplicate' }
  | { type: 'deselect' }
  | { type: 'nudge'; dx: number; dz: number; fine: boolean }
  | { type: 'rotate'; direction: 1 | -1 };

/** Pure mapping from a key event to an editor action (documented in the help dialog). */
export function actionForKey(e: KeyLike): Action | undefined {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (mod && key === 'z') return e.shiftKey ? { type: 'redo' } : { type: 'undo' };
  if (mod && key === 'y') return { type: 'redo' };
  if (mod && key === 'd') return { type: 'duplicate' };
  if (mod || e.altKey) return undefined;
  switch (key) {
    case 'Delete':
    case 'Backspace':
      return { type: 'delete' };
    case 'Escape':
      return { type: 'deselect' };
    case 'ArrowLeft':
      return { type: 'nudge', dx: -1, dz: 0, fine: e.shiftKey };
    case 'ArrowRight':
      return { type: 'nudge', dx: 1, dz: 0, fine: e.shiftKey };
    case 'ArrowUp':
      return { type: 'nudge', dx: 0, dz: -1, fine: e.shiftKey };
    case 'ArrowDown':
      return { type: 'nudge', dx: 0, dz: 1, fine: e.shiftKey };
    case 'r':
      return { type: 'rotate', direction: e.shiftKey ? -1 : 1 };
    default:
      return undefined;
  }
}

/** Applies an action to the store. Returns true when it was handled (caller prevents default). */
export function runAction(state: EditorState, action: Action): boolean {
  const sel = state.selection;
  switch (action.type) {
    case 'undo':
      state.undo();
      return true;
    case 'redo':
      state.redo();
      return true;
    case 'deselect':
      state.select(null);
      return true;
    case 'delete':
      if (!sel) return false;
      return state.dispatch(
        sel.kind === 'furniture'
          ? deleteFurniture([sel.id])
          : sel.kind === 'wall'
            ? deleteWall(sel.id)
            : sel.kind === 'opening'
              ? deleteOpening(sel.id)
              : deleteRoom(sel.id),
      );
    case 'duplicate': {
      if (sel?.kind !== 'furniture') return false;
      let created = '';
      const ok = state.dispatch(duplicateFurniture(sel.id, 0.3, (id) => (created = id)));
      if (ok) state.select({ kind: 'furniture', id: created });
      return ok;
    }
    case 'nudge': {
      if (sel?.kind !== 'furniture') return false;
      const item = state.history.present.variant.furniture.find((f) => f.id === sel.id);
      if (!item) return false;
      const step = action.fine ? 0.01 : Math.max(state.gridStep, 0.01);
      return state.dispatch(
        moveFurniture(
          sel.id,
          item.position.x + action.dx * step,
          item.position.z + action.dz * step,
          `nudge-${sel.id}`,
        ),
      );
    }
    case 'rotate': {
      if (sel?.kind !== 'furniture') return false;
      const item = state.history.present.variant.furniture.find((f) => f.id === sel.id);
      if (!item) return false;
      return state.dispatch(
        rotateFurniture(sel.id, snapAngle(item.rotationY) + (action.direction * Math.PI) / 12),
      );
    }
  }
}

/** Don't steal keys from form fields. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}
