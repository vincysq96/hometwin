import { centroid, signedArea } from '@hometwin/editor-core';
import { validateScene } from '@hometwin/scene-schema';
import sample from '@hometwin/scene-schema/fixtures/valid/three-rooms.json';
import { Box, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import '../../i18n/design';
import { useRegisterCommands, type Command } from '../design/commands';
import { furnishSample } from '../design/sample';
import { useCatalog } from '../editor/catalog';
import { LookControls, useLookCommands } from './LookControls';
import type { CameraPreset } from './studio-frame';
import { surfaceCatalog } from './surfaces';

const StyledViewer = lazy(() => import('./StyledViewer'));

/**
 * Public demo (M7): the sample scene shipped with the scene schema, validated in the browser,
 * furnished with catalogue models and shown full-window in the studio look, with the room list,
 * the look controls and palette commands.
 */
export function DemoPage() {
  const { t, i18n } = useTranslation();
  const result = useMemo(() => validateScene(sample), []);
  const catalog = useCatalog();
  const assets = useMemo(
    () => new Map((catalog.data?.assets ?? []).map((a) => [a.id, a])),
    [catalog.data],
  );
  const surfaces = useMemo(() => surfaceCatalog(catalog.data), [catalog.data]);
  const scene = result.ok ? result.value : undefined;
  const layout = useMemo(
    () => scene && furnishSample(scene.variant, scene.geometry.floors[0].id, assets),
    [scene, assets],
  );
  const [preset, setPreset] = useState<CameraPreset>('isometric');
  const [focus, setFocus] = useState<[number, number, number] | undefined>();
  const [resetKey, setResetKey] = useState(0);
  const [panelOpen, setPanelOpen] = useState(true);
  const camera = useMemo(
    () => ({
      preset,
      setPreset,
      reset: () => {
        setFocus(undefined);
        setResetKey((k) => k + 1);
      },
    }),
    [preset],
  );

  const floor = scene?.geometry.floors[0];
  const rooms = useMemo(
    () =>
      (floor?.rooms ?? []).map((r) => {
        const c = centroid(r.outline);
        return {
          id: r.id,
          name: r.name,
          type: r.type,
          area: Math.abs(signedArea(r.outline)),
          center: [c.x, (floor?.elevation ?? 0) + 0.5, c.z] as [number, number, number],
        };
      }),
    [floor],
  );
  const fmt = (n: number) => n.toLocaleString(i18n.resolvedLanguage, { maximumFractionDigits: 1 });
  const total = rooms.reduce((s, r) => s + r.area, 0);

  const look = useLookCommands(camera);
  const commands = useMemo<Command[]>(
    () => [
      ...rooms.map((r) => ({
        id: `room-${r.id}`,
        group: t('design.group_rooms'),
        label: t('design.cmd_room', { name: r.name }),
        keywords: r.type,
        run: () => {
          setFocus(r.center);
        },
      })),
      ...look,
    ],
    [rooms, look, t],
  );
  useRegisterCommands('demo', commands);

  if (!scene || !layout) {
    return (
      <p role="alert" className="error">
        {t('demo.invalid')}
      </p>
    );
  }
  return (
    <section className="stage-page" aria-labelledby="demo-title">
      <h1 id="demo-title" className="visually-hidden">
        {t('demo.title')}
      </h1>
      <Suspense fallback={<p className="stage-loading">{t('demo.loading')}</p>}>
        <StyledViewer
          id="demo"
          geometry={scene.geometry}
          layout={layout}
          assets={assets}
          surfaces={surfaces}
          label={t('demo.viewerLabel')}
          preset={preset}
          focus={focus}
          resetKey={resetKey}
        />
      </Suspense>
      <aside className="stage-panel glass" aria-labelledby="demo-rooms">
        <div className="stage-panel-head">
          <h2 id="demo-rooms">{t('design.rooms')}</h2>
          <button
            type="button"
            className="icon-button"
            aria-expanded={panelOpen}
            aria-label={panelOpen ? t('design.collapse') : t('design.expand')}
            onClick={() => {
              setPanelOpen((o) => !o);
            }}
          >
            {panelOpen ? (
              <PanelLeftClose size={16} aria-hidden />
            ) : (
              <PanelLeftOpen size={16} aria-hidden />
            )}
          </button>
        </div>
        {panelOpen && (
          <>
            <ul className="room-list">
              {rooms.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="room-row"
                    onClick={() => {
                      setFocus(r.center);
                    }}
                  >
                    <Box size={15} aria-hidden />
                    <span className="room-row-name">{r.name}</span>
                    <span className="room-row-area">
                      {t('design.roomArea', { area: fmt(r.area) })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="total">{t('design.totalArea', { area: fmt(total) })}</p>
          </>
        )}
      </aside>
      <div className="dock glass" role="group" aria-label={t('design.look')}>
        <LookControls camera={camera} />
      </div>
    </section>
  );
}
