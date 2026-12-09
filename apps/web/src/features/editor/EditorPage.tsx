import { assetName, type CatalogAsset } from '@hometwin/catalog';
import { randomIds } from '@hometwin/editor-core';
import type { FurnitureItem } from '@hometwin/scene-schema';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { PanelsTopLeft } from 'lucide-react';
import '../../i18n/structures';
import { useRegisterCommands, type Command } from '../design/commands';
import { LookControls, useLookCommands } from '../viewer/LookControls';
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
  const { t, i18n } = useTranslation();
  const store = useEditorStore();
  const view = useEditor((s) => s.view);
  const byId = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const labelFor = useCallback(
    (item: FurnitureItem) => {
      const asset = byId.get(item.assetId);
      return item.label ?? (asset ? assetName(asset, i18n.language) : item.assetId);
    },
    [byId, i18n.language],
  );

  const [panelsHidden, setPanelsHidden] = useState(false);
  const commands = useEditorCommands(api, onCompare);
  useRegisterCommands('editor', commands);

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
    <div className="editor" data-panels={panelsHidden ? 'hidden' : 'shown'}>
      <Toolbar
        variants={variants}
        onSwitchVariant={onSwitchVariant}
        onDuplicateVariant={onDuplicateVariant}
        onSaveNow={() => void saveNow(store, api)}
        {...(onCompare ? { onCompare } : {})}
      >
        <button
          type="button"
          className="icon-button panels-toggle"
          aria-pressed={panelsHidden}
          aria-label={t(panelsHidden ? 'editorShell.panelsShow' : 'editorShell.panelsHide')}
          title={t(panelsHidden ? 'editorShell.panelsShow' : 'editorShell.panelsHide')}
          onClick={() => {
            setPanelsHidden((h) => !h);
          }}
        >
          <PanelsTopLeft size={16} aria-hidden />
        </button>
      </Toolbar>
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
          {view !== 'plan' && (
            <div className="dock glass" role="group" aria-label={t('editorShell.lookDock')}>
              <LookControls />
            </div>
          )}
          <p className="hint">{t('editor.shortcuts')}</p>
        </div>
        <div className="editor-right">
          <PropertiesPanel labelFor={labelFor} />
        </div>
      </div>
    </div>
  );
}

/** Palette commands of the editor (M7): views, cameras, tools, floors, rooms, undo, save. */
function useEditorCommands(api: SceneApi, onCompare: (() => void) | undefined): Command[] {
  const { t } = useTranslation();
  const store = useEditorStore();
  const floors = useEditor((s) => s.history.present.geometry.floors);
  const floorId = useEditor((s) => s.floorId);
  const look = useLookCommands();
  return useMemo(() => {
    const group = t('editorShell.cmdGroup');
    const s = () => store.getState();
    const rooms = floors.find((f) => f.id === floorId)?.rooms ?? [];
    const out: Command[] = [
      ...(['split', 'plan', '3d'] as const).map((v) => ({
        id: `view-${v}`,
        group,
        label: `${t('editor.view')}: ${t(v === 'split' ? 'editor.viewSplit' : v === 'plan' ? 'editor.viewPlan' : 'editor.view3d')}`,
        run: () => {
          s().setView(v);
        },
      })),
      ...(['orbit', 'top', 'walk'] as const).map((c) => ({
        id: `camera-${c}`,
        group,
        label: `${t('editor.camera')}: ${t(c === 'orbit' ? 'editor.cameraOrbit' : c === 'top' ? 'editor.cameraTop' : 'editor.cameraWalk')}`,
        run: () => {
          s().setCamera(c);
        },
      })),
      ...(['select', 'wall', 'room'] as const).map((tl) => ({
        id: `tool-${tl}`,
        group,
        label: t(
          tl === 'select' ? 'editor.select' : tl === 'wall' ? 'editor.drawWall' : 'editor.roomTool',
        ),
        run: () => {
          s().setTool(tl);
        },
      })),
      {
        id: 'undo',
        group,
        label: t('editor.undo'),
        run: () => {
          s().undo();
        },
      },
      {
        id: 'redo',
        group,
        label: t('editor.redo'),
        run: () => {
          s().redo();
        },
      },
      { id: 'save', group, label: t('editor.saveNow'), run: () => void saveNow(store, api) },
      ...(onCompare ? [{ id: 'compare', group, label: t('compare.open'), run: onCompare }] : []),
      ...floors.map((f) => ({
        id: `floor-${f.id}`,
        group,
        label: t('editorShell.cmdFloor', { name: f.name }),
        run: () => {
          s().setFloor(f.id);
        },
      })),
      ...rooms.map((r) => ({
        id: `room-${r.id}`,
        group,
        label: t('editorShell.cmdRoom', { name: r.name }),
        keywords: r.type,
        run: () => {
          s().select({ kind: 'room', id: r.id });
        },
      })),
      ...look,
    ];
    return out;
  }, [t, store, api, onCompare, floors, floorId, look]);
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
