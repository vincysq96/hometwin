import type { P2 } from '@hometwin/editor-core';
import { useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';

/** Size of the drawing sheet in its own units (the interpretation is scale-free). */
export const SHEET = { width: 1000, height: 700 };

const path = (s: readonly P2[]) =>
  s.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.z.toFixed(1)}`).join(' ');

/**
 * A sheet to draw a floor plan freehand (mouse, pen or finger). Strokes are kept as point
 * lists in sheet units; the same interpretation as a scanned drawing reads them afterwards.
 */
export function FreehandCanvas({ onDone }: { onDone: (strokes: P2[][]) => void }) {
  const { t } = useTranslation();
  const svg = useRef<SVGSVGElement>(null);
  const [strokes, setStrokes] = useState<P2[][]>([]);
  const [current, setCurrent] = useState<P2[] | null>(null);

  // The sheet keeps the viewBox's aspect ratio (CSS), so a plain scale maps screen to sheet.
  const at = (e: PointerEvent): P2 | undefined => {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return undefined;
    const x = ((e.clientX - box.left) * SHEET.width) / (box.width || SHEET.width);
    const z = ((e.clientY - box.top) * SHEET.height) / (box.height || SHEET.height);
    return {
      x: Math.min(SHEET.width, Math.max(0, x)),
      z: Math.min(SHEET.height, Math.max(0, z)),
    };
  };

  return (
    <section className="freehand" aria-labelledby="draw-title">
      <h2 id="draw-title">{t('start.drawTitle')}</h2>
      <p className="hint">{t('start.drawHint')}</p>
      <svg
        ref={svg}
        className="freehand-sheet"
        viewBox={`0 0 ${String(SHEET.width)} ${String(SHEET.height)}`}
        role="img"
        aria-label={t('start.drawCanvas')}
        onPointerDown={(e) => {
          const p = at(e);
          if (!p) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setCurrent([p]);
        }}
        onPointerMove={(e) => {
          if (!current) return;
          const p = at(e);
          const last = current[current.length - 1];
          if (p && last && Math.hypot(p.x - last.x, p.z - last.z) >= 2) setCurrent([...current, p]);
        }}
        onPointerUp={() => {
          if (current && current.length > 1) setStrokes([...strokes, current]);
          setCurrent(null);
        }}
        onPointerCancel={() => {
          setCurrent(null);
        }}
      >
        <defs>
          <pattern id="freehand-grid" width="50" height="50" patternUnits="userSpaceOnUse">
            <path d="M50 0H0V50" className="grid" />
          </pattern>
        </defs>
        <rect width={SHEET.width} height={SHEET.height} fill="url(#freehand-grid)" />
        {strokes.map((s, i) => (
          <path key={i} d={path(s)} className="stroke" />
        ))}
        {current && <path d={path(current)} className="stroke" />}
      </svg>
      <div className="choices">
        <span aria-live="polite">{t('start.strokes', { count: strokes.length })}</span>
        <button
          type="button"
          className="button secondary"
          disabled={!strokes.length}
          onClick={() => {
            setStrokes(strokes.slice(0, -1));
          }}
        >
          {t('start.undoStroke')}
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={!strokes.length}
          onClick={() => {
            setStrokes([]);
          }}
        >
          {t('start.clear')}
        </button>
        <button
          type="button"
          className="button"
          disabled={strokes.length < 3}
          onClick={() => {
            onDone(strokes);
          }}
        >
          {t('start.drawDone')}
        </button>
      </div>
    </section>
  );
}
