import { useCallback, useEffect, useSyncExternalStore } from 'react';

/**
 * Theme of the M7 UI (ADR 0019): light "studio", dark "glass", or follow the system. The choice is
 * stored in localStorage and applied as `data-theme` on <html>, where the design tokens read it.
 */
export type ThemeChoice = 'system' | 'studio' | 'glass';
export type Theme = Exclude<ThemeChoice, 'system'>;

const KEY = 'hometwin.theme';
const listeners = new Set<() => void>();

export function readChoice(storage: Pick<Storage, 'getItem'> = localStorage): ThemeChoice {
  const v = storage.getItem(KEY);
  return v === 'studio' || v === 'glass' ? v : 'system';
}

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): Theme {
  if (choice === 'system') return prefersDark ? 'glass' : 'studio';
  return choice;
}

function prefersDark() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  mq?.addEventListener('change', fn);
  return () => {
    listeners.delete(fn);
    mq?.removeEventListener('change', fn);
  };
}

/** Sets data-theme on <html> from the stored choice and the system preference. */
export function applyStoredTheme() {
  document.documentElement.dataset.theme = resolveTheme(readChoice(), prefersDark());
}

export function useTheme() {
  const choice = useSyncExternalStore(subscribe, () => readChoice());
  const dark = useSyncExternalStore(subscribe, prefersDark);
  const theme = resolveTheme(choice, dark);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  const setChoice = useCallback((c: ThemeChoice) => {
    if (c === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, c);
    listeners.forEach((l) => {
      l();
    });
  }, []);
  return { choice, theme, setChoice };
}

/** Background of the 3D views for each theme (the studio floor is drawn a shade darker). */
export const BACKDROP: Record<Theme, string> = { studio: '#ebe8e3', glass: '#16181c' };

/** Backdrop colour for 3D canvases, following the current theme. */
export function useBackdrop(): string {
  return BACKDROP[useTheme().theme];
}
