import { validateGeometry } from '@hometwin/scene-schema';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { httpSceneApi, type SceneApi } from '../editor/persistence';
import { isoThumb } from './iso-thumb';

const FILL = {
  'plinth-top': 'var(--thumb-plinth)',
  'plinth-side': 'var(--thumb-plinth)',
  floor: 'var(--thumb-floor)',
  'wall-side': 'var(--thumb-wall)',
  'wall-cap': 'var(--thumb-cap)',
} as const;

/**
 * Isometric dollhouse preview of a home's ground floor for the gallery (M7). Loaded lazily with
 * the scene validator; the geometry is validated like everywhere else. Decorative: the card's
 * heading names the home. Fetched only once the card scrolls into view: a gallery of many homes
 * must not queue one request per home ahead of what the user does next.
 */
export default function HomeThumb({
  homeId,
  api = httpSceneApi,
}: {
  homeId: string;
  api?: SceneApi;
}) {
  const placeholder = useRef<HTMLSpanElement>(null);
  const seen = useInView(placeholder);
  const q = useQuery({
    queryKey: ['home-thumb', homeId],
    enabled: seen,
    // The signal cancels the download when the card goes away (the user opened a home).
    queryFn: async ({ signal }) => {
      const g = await api.loadGeometry(homeId, signal);
      const v = validateGeometry(g.geometry);
      return v.ok ? v.value : null;
    },
    staleTime: 60_000,
  });
  const drawing = useMemo(() => (q.data ? isoThumb(q.data) : null), [q.data]);
  if (!drawing || drawing.polys.length === 0)
    return <span ref={placeholder} className="thumb" aria-hidden />;
  return (
    <svg className="thumb" viewBox={drawing.viewBox.join(' ')} aria-hidden focusable="false">
      {drawing.polys.map((p, i) => (
        <polygon
          key={i}
          points={p.points.map(([u, v]) => `${u.toFixed(3)},${v.toFixed(3)}`).join(' ')}
          fill={FILL[p.kind]}
          stroke={p.kind === 'wall-side' ? 'var(--thumb-edge)' : 'none'}
          strokeWidth={0.015}
        />
      ))}
    </svg>
  );
}

/** True once the element has been near the viewport (always, without IntersectionObserver). */
function useInView(ref: React.RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (seen || !el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setSeen(true);
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => {
      io.disconnect();
    };
  }, [ref, seen]);
  return seen;
}
