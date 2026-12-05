import { Gauge, RotateCcw, Scissors, Video } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import '../../i18n/design';
import type { Command } from '../design/commands';
import { CUTS, useRenderPrefs, type CutChoice, type QualityChoice } from './render-prefs';
import type { CameraPreset } from './studio-frame';

const QUALITIES: QualityChoice[] = ['auto', 'fast', 'balanced', 'high'];
const CUT_CHOICES: CutChoice[] = [...CUTS, 'full'];

function useCutLabel() {
  const { t, i18n } = useTranslation();
  return (c: CutChoice) =>
    c === 'full'
      ? t('design.cutFull')
      : `${c.toLocaleString(i18n.resolvedLanguage, { minimumFractionDigits: 1 })} m`;
}

/**
 * Dollhouse cut, render quality and (optionally) camera preset for the 3D views (M7). The cut and
 * quality are shared preferences; the camera preset belongs to the page.
 */
export function LookControls({
  camera,
}: {
  camera?: { preset: CameraPreset; setPreset: (p: CameraPreset) => void; reset: () => void };
}) {
  const { t } = useTranslation();
  const prefs = useRenderPrefs();
  const cutLabel = useCutLabel();
  return (
    <>
      <fieldset className="look-field">
        <legend>
          <Scissors size={14} aria-hidden /> {t('design.cutHeight')}
        </legend>
        <div className="segmented">
          {CUT_CHOICES.map((c) => (
            <button
              key={String(c)}
              type="button"
              aria-pressed={prefs.cut === c}
              onClick={() => {
                prefs.setCut(c);
              }}
            >
              {cutLabel(c)}
            </button>
          ))}
        </div>
      </fieldset>
      {camera && (
        <fieldset className="look-field">
          <legend>
            <Video size={14} aria-hidden /> {t('design.camera')}
          </legend>
          <div className="segmented">
            {(['isometric', 'perspective'] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={camera.preset === p}
                onClick={() => {
                  camera.setPreset(p);
                }}
              >
                {t(`design.${p}`)}
              </button>
            ))}
            <button
              type="button"
              aria-label={t('design.cmd_reset')}
              title={t('design.cmd_reset')}
              onClick={camera.reset}
            >
              <RotateCcw size={14} aria-hidden />
            </button>
          </div>
        </fieldset>
      )}
      <fieldset className="look-field">
        <legend>
          <Gauge size={14} aria-hidden /> {t('design.quality')}
        </legend>
        <div className="segmented">
          {QUALITIES.map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={prefs.quality === l}
              title={
                l === 'auto'
                  ? t('design.qualityHint', { level: t(`design.quality_${prefs.auto}`) })
                  : undefined
              }
              onClick={() => {
                prefs.setQuality(l);
              }}
            >
              {t(`design.quality_${l}`)}
            </button>
          ))}
        </div>
      </fieldset>
    </>
  );
}

/** Palette commands for the shared 3D preferences (and the camera, when the page has one). */
export function useLookCommands(camera?: {
  setPreset: (p: CameraPreset) => void;
  reset: () => void;
}): Command[] {
  const { t } = useTranslation();
  const prefs = useRenderPrefs();
  const cutLabel = useCutLabel();
  const { setCut, setQuality } = prefs;
  return useMemo(() => {
    const group = t('design.group_look');
    return [
      ...CUT_CHOICES.map((c) => ({
        id: `cut-${String(c)}`,
        group,
        label: t('design.cmd_cut', { name: cutLabel(c) }),
        run: () => {
          setCut(c);
        },
      })),
      ...QUALITIES.map((l) => ({
        id: `quality-${l}`,
        group,
        label: t('design.cmd_quality', { name: t(`design.quality_${l}`) }),
        run: () => {
          setQuality(l);
        },
      })),
      ...(camera
        ? [
            ...(['isometric', 'perspective'] as const).map((p) => ({
              id: `camera-${p}`,
              group,
              label: t('design.cmd_camera', { name: t(`design.${p}`) }),
              run: () => {
                camera.setPreset(p);
              },
            })),
            { id: 'camera-reset', group, label: t('design.cmd_reset'), run: camera.reset },
          ]
        : []),
    ];
    // cutLabel only depends on the language, already covered by t.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, setCut, setQuality, camera]);
}
