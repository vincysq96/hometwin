import { validateGeometry } from '@hometwin/scene-schema';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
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
 * heading names the home.
 */
export default function HomeThumb({
  homeId,
  api = httpSceneApi,
}: {
  homeId: string;
  api?: SceneApi;
}) {
  const q = useQuery({
    queryKey: ['home-thumb', homeId],
    queryFn: async () => {
      const g = await api.loadGeometry(homeId);
      const v = validateGeometry(g.geometry);
      return v.ok ? v.value : null;
    },
    staleTime: 60_000,
  });
  const drawing = useMemo(() => (q.data ? isoThumb(q.data) : null), [q.data]);
  if (!drawing || drawing.polys.length === 0) return <span className="thumb" aria-hidden />;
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
