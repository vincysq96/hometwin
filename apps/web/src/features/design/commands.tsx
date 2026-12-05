import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

/** An entry of the command palette (M7). */
export interface Command {
  id: string;
  label: string;
  group: string;
  /** Extra words to match (e.g. the room type). */
  keywords?: string;
  run: () => void;
}

interface Registry {
  /** Page commands by source; the shell adds its own. */
  sources: ReadonlyMap<string, readonly Command[]>;
  set: (source: string, commands: readonly Command[] | undefined) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
}

const Ctx = createContext<Registry | null>(null);

export function CommandsProvider({ children }: { children: ReactNode }) {
  const [sources, setSources] = useState<ReadonlyMap<string, readonly Command[]>>(new Map());
  const [open, setOpen] = useState(false);
  const set = useCallback((source: string, commands: readonly Command[] | undefined) => {
    setSources((prev) => {
      const next = new Map(prev);
      if (commands) next.set(source, commands);
      else next.delete(source);
      return next;
    });
  }, []);
  const value = useMemo(() => ({ sources, set, open, setOpen }), [sources, set, open]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCommandRegistry(): Registry {
  const r = useContext(Ctx);
  if (!r) throw new Error('useCommandRegistry outside CommandsProvider');
  return r;
}

/**
 * Adds a page's commands to the palette while the page is mounted. Pass a memoised array: the
 * palette updates whenever it changes. Without a provider (unit tests of a single panel) it
 * does nothing.
 */
export function useRegisterCommands(source: string, commands: readonly Command[]) {
  const r = useContext(Ctx);
  const set = r?.set;
  useEffect(() => {
    if (!set) return;
    set(source, commands);
    return () => {
      set(source, undefined);
    };
  }, [set, source, commands]);
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Every word of the query must appear in the label, keywords or group (accents and case
 *  ignored). */
export function filterCommands(commands: readonly Command[], query: string): Command[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...commands];
  return commands.filter((c) => {
    const hay = fold(`${c.label} ${c.keywords ?? ''} ${c.group}`);
    return words.every((w) => hay.includes(w));
  });
}

/** Opens the palette on Ctrl+K / Cmd+K. */
export function useCommandShortcut(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
}
