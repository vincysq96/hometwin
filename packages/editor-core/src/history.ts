import type { HomeScene } from '@hometwin/scene-schema';
import { validateScene, type ValidationIssue } from '@hometwin/scene-schema';
import { CommandError, type Command, type CommandContext } from './commands';

interface Entry {
  label: string;
  mergeKey: string | undefined;
  before: HomeScene;
}

/** Immutable undo/redo history. `present` is always a schema-valid scene. */
export interface History {
  readonly past: readonly Entry[];
  readonly present: HomeScene;
  readonly future: readonly Entry[];
}

export type ExecuteResult =
  | { ok: true; history: History }
  | { ok: false; history: History; error: string; issues?: ValidationIssue[] };

export function createHistory(scene: HomeScene): History {
  return { past: [], present: scene, future: [] };
}

/**
 * Runs a command; the result must pass full scene validation (schema + integrity) or it is rejected
 * and the history is unchanged. Unlimited depth; same-mergeKey commands coalesce.
 */
export function execute(history: History, command: Command, ctx: CommandContext): ExecuteResult {
  let next: HomeScene;
  try {
    next = command.run(history.present, ctx);
  } catch (err) {
    if (err instanceof CommandError) return { ok: false, history, error: err.message };
    throw err;
  }
  if (next === history.present) return { ok: true, history };
  const validation = validateScene(next);
  if (!validation.ok) {
    return {
      ok: false,
      history,
      error: 'The change would make the scene invalid',
      issues: validation.issues,
    };
  }
  const last = history.past[history.past.length - 1];
  const merge =
    command.mergeKey !== undefined &&
    last?.mergeKey === command.mergeKey &&
    history.future.length === 0;
  const past = merge
    ? history.past
    : [
        ...history.past,
        { label: command.label, mergeKey: command.mergeKey, before: history.present },
      ];
  return { ok: true, history: { past, present: next, future: [] } };
}

export function undo(history: History): History {
  const last = history.past[history.past.length - 1];
  if (!last) return history;
  return {
    past: history.past.slice(0, -1),
    present: last.before,
    future: [
      { label: last.label, mergeKey: undefined, before: history.present },
      ...history.future,
    ],
  };
}

export function redo(history: History): History {
  const [next, ...rest] = history.future;
  if (!next) return history;
  return {
    past: [...history.past, { label: next.label, mergeKey: undefined, before: history.present }],
    present: next.before,
    future: rest,
  };
}

export const canUndo = (h: History): boolean => h.past.length > 0;
export const canRedo = (h: History): boolean => h.future.length > 0;
export const undoLabel = (h: History): string | undefined => h.past[h.past.length - 1]?.label;
export const redoLabel = (h: History): string | undefined => h.future[0]?.label;

/** Ends the current merge group (call on pointer-up) so the next drag is a separate step. */
export function sealMerge(history: History): History {
  const last = history.past[history.past.length - 1];
  if (!last?.mergeKey) return history;
  return { ...history, past: [...history.past.slice(0, -1), { ...last, mergeKey: undefined }] };
}

/** Replaces the present (e.g. after loading from the server) and clears undo/redo. */
export const reset = (scene: HomeScene): History => createHistory(scene);
