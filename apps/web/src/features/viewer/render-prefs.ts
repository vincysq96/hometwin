import { useCallback, useSyncExternalStore } from 'react';
import type { Quality } from './modern3d';

/**
 * 3D preferences shared by every view (ADR 0018), kept in localStorage:
 * - quality: 'auto' (picked from the GPU) or a fixed level;
 * - cut: dollhouse cut height in metres, or 'full' for whole walls.
 */
export type QualityChoice = 'auto' | Quality;
export type CutChoice = number | 'full';

export const CUTS = [0.9, 1.2, 1.6] as const;
export const DEFAULT_CUT: CutChoice = 1.2;

const Q_KEY = 'hometwin.quality';
const C_KEY = 'hometwin.cut';
const listeners = new Set<() => void>();
let autoLevel: Quality = 'balanced';

export function parseQuality(v: string | null): QualityChoice {
  return v === 'fast' || v === 'balanced' || v === 'high' ? v : 'auto';
}

export function parseCut(v: string | null): CutChoice {
  if (v === 'full') return 'full';
  const n = Number(v);
  return v !== null && (CUTS as readonly number[]).includes(n) ? n : DEFAULT_CUT;
}

/** The cut to give the geometry builders (undefined = whole walls). */
export const cutHeight = (c: CutChoice): number | undefined => (c === 'full' ? undefined : c);

function notify() {
  listeners.forEach((l) => {
    l();
  });
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Called once per page by the GPU probe in the first canvas. */
export function setAutoQuality(q: Quality) {
  if (q === autoLevel) return;
  autoLevel = q;
  notify();
}

export function useRenderPrefs() {
  const quality = useSyncExternalStore(subscribe, () => parseQuality(localStorage.getItem(Q_KEY)));
  const cut = useSyncExternalStore(subscribe, () => parseCut(localStorage.getItem(C_KEY)));
  const auto = useSyncExternalStore(subscribe, () => autoLevel);
  const setQuality = useCallback((q: QualityChoice) => {
    if (q === 'auto') localStorage.removeItem(Q_KEY);
    else localStorage.setItem(Q_KEY, q);
    notify();
  }, []);
  const setCut = useCallback((c: CutChoice) => {
    localStorage.setItem(C_KEY, String(c));
    notify();
  }, []);
  return {
    quality,
    /** The level actually used. */
    level: quality === 'auto' ? auto : quality,
    auto,
    cut,
    setQuality,
    setCut,
  };
}
