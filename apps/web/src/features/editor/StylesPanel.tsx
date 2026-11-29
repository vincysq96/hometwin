import type { CatalogAsset } from '@hometwin/catalog';
import { applyStyle, planStyle } from '@hometwin/editor-core';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useEditor, useEditorStore, useSurfaceCatalog } from './context';

/**
 * Styles (M4): applies a declarative catalogue style to the current variant — floor and wall
 * finishes, lighting and, optionally, furniture models of the same category in that style.
 * One undoable command; duplicate the variant first to compare before and after.
 */
export function StylesPanel({ assets }: { assets: readonly CatalogAsset[] }) {
  const { t } = useTranslation();
  const store = useEditorStore();
  const scene = useEditor((s) => s.history.present);
  const { styles, materials } = useSurfaceCatalog();
  const list = [...styles.values()];
  const selectId = useId();
  const swapId = useId();
  const current = scene.variant.styleId;
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const [swap, setSwap] = useState(true);
  const styleId = chosen ?? current ?? list[0]?.id;
  const style = styleId ? styles.get(styleId) : undefined;
  const plan = useMemo(
    () => (style ? planStyle(scene, style, assets, swap) : undefined),
    [scene, style, assets, swap],
  );
  const name = (id: string) => t(`styles.${id}`, { defaultValue: id });

  if (list.length === 0) return null;
  const swatch = (materialId: string) => {
    const m = materials.get(materialId);
    return (
      <span
        className="swatch"
        style={{ background: m?.color ?? '#ccc' }}
        title={m?.name}
        aria-hidden="true"
      />
    );
  };
  return (
    <section className="panel" aria-labelledby="styles-title">
      <h2 id="styles-title">{t('stylesPanel.title')}</h2>
      <p className="hint">
        {current ? t('stylesPanel.current', { name: name(current) }) : t('stylesPanel.none')}
      </p>
      <label htmlFor={selectId}>{t('stylesPanel.choose')}</label>
      <select
        id={selectId}
        value={styleId}
        onChange={(e) => {
          setChosen(e.target.value);
        }}
      >
        {list.map((s) => (
          <option key={s.id} value={s.id}>
            {name(s.id)}
          </option>
        ))}
      </select>
      {style && (
        <p className="swatches">
          {swatch(style.floor.default)} {t('stylesPanel.floor')} {swatch(style.walls)}{' '}
          {t('stylesPanel.walls')}
        </p>
      )}
      <div className="check-row">
        <input
          id={swapId}
          type="checkbox"
          checked={swap}
          onChange={(e) => {
            setSwap(e.target.checked);
          }}
        />
        <label htmlFor={swapId}>{t('stylesPanel.swap')}</label>
      </div>
      {plan && (
        <p role="status" className="hint">
          {t('stylesPanel.summary', {
            floors: plan.floors,
            walls: plan.walls,
            swaps: plan.swaps.length,
          })}
        </p>
      )}
      <button
        type="button"
        className="button"
        disabled={!plan || plan.floors + plan.walls + plan.swaps.length === 0}
        onClick={() => {
          if (plan) store.getState().dispatch(applyStyle(plan, assets));
        }}
      >
        {t('stylesPanel.apply', { name: style ? name(style.id) : '' })}
      </button>
      <p className="hint">{t('stylesPanel.tip')}</p>
    </section>
  );
}
