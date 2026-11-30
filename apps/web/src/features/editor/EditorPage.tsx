import type { CatalogAsset } from '@hometwin/catalog';
import { randomIds } from '@hometwin/editor-core';
import type { FurnitureItem } from '@hometwin/scene-schema';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { surfaceCatalog } from '../viewer/surfaces';
import { useCatalog } from './catalog';
import { CatalogPanel } from './CatalogPanel';
import { EditorProvider, useEditor, useEditorStore } from './context';
import {
  httpSceneApi,
  loadScene,
  overwriteServer,
  reloadFromServer,
  saveNow,
  startAutosave,
  type SceneApi,
} from './persistence';
import { PhotosPanel } from './PhotosPanel';
import { FloorsPanel } from './StructurePanels';
import { StylesPanel } from './StylesPanel';
import { PlanView } from './PlanView';
import { PropertiesPanel } from './PropertiesPanel';
import { RoomsPanel } from './RoomsPanel';
import { actionForKey, isTypingTarget, runAction } from './shortcuts';
import { createEditorStore, type EditorStore } from './store';
import { Toolbar } from './Toolbar';

const Scene3D = lazy(() => import('./Scene3D'));

function ConflictBanner({ api }: { api: SceneApi }) {
  const { t } = useTranslation();
  const store = useEditorStore();
  const saveState = useEditor((s) => s.saveState);
  if (saveState !== 'conflict') return null;
  return (
    <div
      role="alertdialog"
      aria-labelledby="conflict-title"
      aria-describedby="conflict-body"
      className="banner warning-banner"
    >
      <strong id="conflict-title">{t('editor.conflictTitle')}</strong>
      <p id="conflict-body">{t('editor.conflictBody')}</p>
      <div className="button-row">
        <button
          type="button"
          className="button secondary"
          onClick={() => void reloadFromServer(store, api)}
        >
          {t('editor.reloadTheirs')}
        </button>
        <button type="button" className="button" onClick={() => void overwriteServer(store, api)}>
          {t('editor.overwriteMine')}
        </button>
      </div>
    </div>
  );
}

function StatusLine() {
  const { t } = useTranslation();
  const store = useEditorStore();
  const message = useEditor((s) => s.message);
  const collisions = useEditor((s) => s.collisions.size);
  return (
    <div className="status-line">
      {collisions > 0 && (
        <p className="warning" role="status">
          {t('editor.collisions', { count: collisions })}
        </p>
      )}
      {message && (
        <p role="alert" className="error">
          {message}{' '}
          <button
            type="button"
            className="link"
            onClick={() => {
              store.getState().dismissMessage();
            }}
          >
            ×
          </button>
        </p>
      )}
    </div>
  );
}

function Workspace({
  api,
  variants,
  onSwitchVariant,
  onDuplicateVariant,
  onCompare,
  assets,
}: {
  api: SceneApi;
  variants: { id: string; name: string }[];
  onSwitchVariant: (id: string) => void;
  onDuplicateVariant: () => void;
  onCompare?: () => void;
  assets: readonly CatalogAsset[];
}) {
  const { t } = useTranslation();
  const store = useEditorStore();
  const view = useEditor((s) => s.view);
  const byId = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const labelFor = useCallback(
    (item: FurnitureItem) => item.label ?? byId.get(item.assetId)?.name ?? item.assetId,
    [byId],
  );

  useEffect(() => startAutosave(store, api), [store, api]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const action = actionForKey(e);
      if (action && runAction(store.getState(), action)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [store]);
  // Flush pending edits when leaving the page.
  useEffect(() => {
    const flush = () => void saveNow(store, api);
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [store, api]);

  return (
    <div className="editor">
      <Toolbar
        variants={variants}
        onSwitchVariant={onSwitchVariant}
        onDuplicateVariant={onDuplicateVariant}
        onSaveNow={() => void saveNow(store, api)}
        {...(onCompare ? { onCompare } : {})}
      />
      <ConflictBanner api={api} />
      <div className="editor-body">
        <div className="editor-left">
          <FloorsPanel />
          <RoomsPanel />
          <PhotosPanel homeId={store.getState().persisted.homeId} />
          <StylesPanel assets={assets} />
          <CatalogPanel assets={assets} />
        </div>
        <div className={`editor-center view-${view}`}>
          {view !== '3d' && <PlanView labelFor={labelFor} />}
          {view !== 'plan' && (
            <Suspense fallback={<p aria-busy="true">{t('editor.loading3d')}</p>}>
              <Scene3D />
            </Suspense>
          )}
          <StatusLine />
          <p className="hint">{t('editor.shortcuts')}</p>
        </div>
        <PropertiesPanel labelFor={labelFor} />
      </div>
    </div>
  );
}

type Loaded = Awaited<ReturnType<typeof loadScene>>;

/** One editing session for one variant: the store lives exactly as long as this component. */
function LoadedEditor({ api, homeId, data }: { api: SceneApi; homeId: string; data: Loaded }) {
  const { t } = useTranslation();
  const [, setParams] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const catalog = useCatalog();
  const [store] = useState<EditorStore>(() =>
    createEditorStore(data.scene, data.persisted, randomIds()),
  );

  const switchVariant = async (id: string) => {
    await saveNow(store, api);
    setParams({ variant: id });
  };

  const duplicateVariant = async () => {
    await saveNow(store, api);
    const { persisted } = store.getState();
    const current = data.variants.find((v) => v.id === persisted.variantId);
    const created = await api.createVariant(
      homeId,
      t('editor.newVariantName', { name: current?.name ?? '' }),
      persisted.variantId,
    );
    await qc.invalidateQueries({ queryKey: ['scene', homeId] });
    setParams({ variant: created.id });
  };

  const catalogIndex = useMemo(
    () => new Map((catalog.data?.assets ?? []).map((a) => [a.id, a])),
    [catalog.data],
  );
  const surfaces = useMemo(() => surfaceCatalog(catalog.data), [catalog.data]);

  return (
    <EditorProvider store={store} catalog={catalogIndex} surfaces={surfaces}>
      <p>
        <Link to="/">← {t('editor.back')}</Link>
      </p>
      {catalog.isError && (
        <p role="alert" className="warning">
          {t('catalog.loadError')}
        </p>
      )}
      <Workspace
        api={api}
        variants={data.variants}
        onSwitchVariant={(id) => void switchVariant(id)}
        onDuplicateVariant={() => void duplicateVariant()}
        onCompare={() =>
          void saveNow(store, api).then(() =>
            navigate(`/homes/${homeId}/compare?a=${store.getState().persisted.variantId}`),
          )
        }
        assets={catalog.data?.assets ?? []}
      />
    </EditorProvider>
  );
}

export function EditorPage({ api = httpSceneApi }: { api?: SceneApi }) {
  const { t } = useTranslation();
  const { homeId = '' } = useParams();
  const [params] = useSearchParams();
  const variantParam = params.get('variant') ?? undefined;
  const scene = useQuery({
    queryKey: ['scene', homeId, variantParam],
    queryFn: () => loadScene(api, homeId, variantParam),
    staleTime: Infinity,
    gcTime: 0,
  });

  if (scene.isError) {
    return (
      <p role="alert" className="error">
        {t('editor.loadError')}
      </p>
    );
  }
  if (!scene.data) return <p aria-busy="true">{t('editor.loading')}</p>;
  return (
    <LoadedEditor
      key={`${homeId}:${scene.data.persisted.variantId}`}
      api={api}
      homeId={homeId}
      data={scene.data}
    />
  );
}

export default EditorPage;
