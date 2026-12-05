import type { VariantSummary } from '@hometwin/api-client';
import { validateGeometry, validateVariant, type HomeScene } from '@hometwin/scene-schema';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { useCatalog } from '../editor/catalog';
import { httpSceneApi, InvalidServerDocument, type SceneApi } from '../editor/persistence';
import { createCameraLink } from './camera-link';
import { LookControls, useLookCommands } from './LookControls';
import { useRegisterCommands } from '../design/commands';
import { download, exportFileName, exportMetadata } from './export';
import type { ViewerExports } from './StyledViewer';
import { surfaceCatalog } from './surfaces';

const StyledViewer = lazy(() => import('./StyledViewer'));

export interface Comparison {
  geometry: HomeScene['geometry'];
  variants: VariantSummary[];
  layouts: Record<string, { name: string; layout: HomeScene['variant'] }>;
}

/** Loads and validates the home geometry and the two variants to compare (never trust the
 *  network). Missing ids default to the first two variants. */
export async function loadComparison(
  api: SceneApi,
  homeId: string,
  ids: [string | undefined, string | undefined],
): Promise<{ data: Comparison; a: string; b: string }> {
  const [g, variants] = await Promise.all([api.loadGeometry(homeId), api.listVariants(homeId)]);
  const geometry = validateGeometry(g.geometry);
  if (!geometry.ok) throw new InvalidServerDocument('Server geometry is invalid');
  const known = new Set(variants.map((v) => v.id));
  const a = ids[0] && known.has(ids[0]) ? ids[0] : variants[0]?.id;
  if (!a) throw new InvalidServerDocument('Home has no variant');
  const b = ids[1] && known.has(ids[1]) ? ids[1] : (variants.find((v) => v.id !== a)?.id ?? a);
  const layouts: Comparison['layouts'] = {};
  for (const id of new Set([a, b])) {
    const v = await api.loadVariant(id);
    const layout = validateVariant(v.layout, geometry.value);
    if (!layout.ok) throw new InvalidServerDocument('Server layout is invalid');
    layouts[id] = { name: v.name, layout: layout.value };
  }
  return { data: { geometry: geometry.value, variants, layouts }, a, b };
}

function Pane({
  side,
  variantId,
  data,
  onChoose,
  link,
}: {
  side: 'left' | 'right';
  variantId: string;
  data: Comparison;
  onChoose: (id: string) => void;
  link: ReturnType<typeof createCameraLink>;
}) {
  const { t } = useTranslation();
  const selectId = useId();
  const catalog = useCatalog();
  const assets = useMemo(
    () => new Map((catalog.data?.assets ?? []).map((a) => [a.id, a])),
    [catalog.data],
  );
  const surfaces = useMemo(() => surfaceCatalog(catalog.data), [catalog.data]);
  const exportsRef = useRef<ViewerExports | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const entry = data.layouts[variantId];
  if (!entry) return null;
  const styleName = entry.layout.styleId
    ? t(`styles.${entry.layout.styleId}`, { defaultValue: entry.layout.styleId })
    : t('compare.noStyle');

  const run = async (kind: 'png' | 'glb') => {
    const api = exportsRef.current;
    if (!api) return;
    setBusy(true);
    setError(false);
    try {
      const blob =
        kind === 'png'
          ? await api.png()
          : await api.glb(
              exportMetadata('HomeTwin', entry.name, entry.layout, assets, surfaces.materials),
            );
      download(blob, exportFileName(entry.name, styleName, kind));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="compare-pane" aria-label={t(`compare.${side}`)}>
      <label htmlFor={selectId}>{t(`compare.${side}`)}</label>
      <select
        id={selectId}
        value={variantId}
        onChange={(e) => {
          onChoose(e.target.value);
        }}
      >
        {data.variants.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
      </select>
      <p className="hint">{t('stylesPanel.current', { name: styleName })}</p>
      <Suspense fallback={<p aria-busy="true">{t('editor.loading3d')}</p>}>
        <StyledViewer
          id={side}
          geometry={data.geometry}
          layout={entry.layout}
          assets={assets}
          surfaces={surfaces}
          label={t('compare.view', { name: entry.name })}
          link={link}
          onReady={(api) => {
            exportsRef.current = api;
          }}
        />
      </Suspense>
      <div className="compare-actions">
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => void run('png')}
        >
          {t('compare.screenshot')}
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => void run('glb')}
        >
          {busy ? t('compare.exporting') : t('compare.glb')}
        </button>
      </div>
      {error && (
        <p role="alert" className="error">
          {t('compare.exportFailed')}
        </p>
      )}
    </section>
  );
}

/** Two variants of a home side by side, cameras linked, each exportable as PNG and GLB (M4). */
export function ComparePage({ api = httpSceneApi }: { api?: SceneApi }) {
  const { t } = useTranslation();
  const { homeId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const syncId = useId();
  const [link] = useState(createCameraLink);
  const [synced, setSynced] = useState(true);
  useRegisterCommands('compare', useLookCommands());
  const ids: [string | undefined, string | undefined] = [
    params.get('a') ?? undefined,
    params.get('b') ?? undefined,
  ];
  const q = useQuery({
    queryKey: ['compare', homeId, ...ids],
    queryFn: () => loadComparison(api, homeId, ids),
    staleTime: 0,
  });
  if (q.isError) {
    return (
      <p role="alert" className="error">
        {t('compare.loadError')}
      </p>
    );
  }
  if (!q.data) return <p aria-busy="true">{t('editor.loading')}</p>;
  const { data, a, b } = q.data;
  const choose = (side: 'a' | 'b', id: string) => {
    setParams({ a: side === 'a' ? id : a, b: side === 'b' ? id : b });
  };
  return (
    <div>
      <p>
        <Link to={`/homes/${homeId}?variant=${a}`}>← {t('compare.back')}</Link>
      </p>
      <div className="compare-head">
        <h1>{t('compare.title')}</h1>
        <div className="look-inline">
          <LookControls />
        </div>
      </div>
      <div className="check-row">
        <input
          id={syncId}
          type="checkbox"
          checked={synced}
          onChange={(e) => {
            link.enabled = e.target.checked;
            setSynced(e.target.checked);
          }}
        />
        <label htmlFor={syncId}>{t('compare.sync')}</label>
      </div>
      <div className="compare">
        <Pane
          side="left"
          variantId={a}
          data={data}
          link={link}
          onChoose={(id) => {
            choose('a', id);
          }}
        />
        <Pane
          side="right"
          variantId={b}
          data={data}
          link={link}
          onChoose={(id) => {
            choose('b', id);
          }}
        />
      </div>
    </div>
  );
}

export default ComparePage;
