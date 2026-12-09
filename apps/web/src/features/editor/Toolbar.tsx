import { redoLabel, undoLabel } from '@hometwin/editor-core';
import { useTranslation } from 'react-i18next';
import { useEditor, useEditorStore } from './context';
import { selectCanRedo, selectCanUndo, type CameraMode, type ViewMode } from './store';

interface Props {
  variants: { id: string; name: string }[];
  onSwitchVariant: (id: string) => void;
  onDuplicateVariant: () => void;
  onSaveNow: () => void;
  /** Opens the side-by-side comparison and export page (M4). */
  onCompare?: () => void;
  /** Extra controls at the start of the toolbar (e.g. the panels toggle). */
  children?: React.ReactNode;
}

export function Toolbar({
  variants,
  onSwitchVariant,
  onDuplicateVariant,
  onSaveNow,
  onCompare,
  children,
}: Props) {
  const { t } = useTranslation();
  const canUndo = useEditor(selectCanUndo);
  const canRedo = useEditor(selectCanRedo);
  const undoText = useEditor((s) => undoLabel(s.history));
  const redoText = useEditor((s) => redoLabel(s.history));
  const tool = useEditor((s) => s.tool);
  const view = useEditor((s) => s.view);
  const camera = useEditor((s) => s.camera);
  const gridStep = useEditor((s) => s.gridStep);
  const snapToWalls = useEditor((s) => s.snapToWalls);
  const saveState = useEditor((s) => s.saveState);
  const variantId = useEditor((s) => s.persisted.variantId);
  const actions = useEditorStore().getState();

  return (
    <div role="toolbar" aria-label={t('editor.toolbar')} className="toolbar">
      {children}
      <div className="toolbar-group">
        <button
          type="button"
          className="button secondary"
          disabled={!canUndo}
          onClick={actions.undo}
          title={undoText}
        >
          {t('editor.undo')}
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={!canRedo}
          onClick={actions.redo}
          title={redoText}
        >
          {t('editor.redo')}
        </button>
      </div>
      <div className="toolbar-group" role="radiogroup" aria-label={t('editor.select')}>
        {(['select', 'wall', 'room'] as const).map((tl) => (
          <button
            key={tl}
            type="button"
            role="radio"
            aria-checked={tool === tl}
            className={`button ${tool === tl ? '' : 'secondary'}`}
            onClick={() => {
              actions.setTool(tl);
            }}
          >
            {t(
              tl === 'select'
                ? 'editor.select'
                : tl === 'wall'
                  ? 'editor.drawWall'
                  : 'editor.roomTool',
            )}
          </button>
        ))}
      </div>
      <label className="inline">
        {t('editor.view')}{' '}
        <select
          value={view}
          onChange={(e) => {
            actions.setView(e.target.value as ViewMode);
          }}
        >
          <option value="split">{t('editor.viewSplit')}</option>
          <option value="plan">{t('editor.viewPlan')}</option>
          <option value="3d">{t('editor.view3d')}</option>
        </select>
      </label>
      <label className="inline">
        {t('editor.camera')}{' '}
        <select
          value={camera}
          onChange={(e) => {
            actions.setCamera(e.target.value as CameraMode);
          }}
        >
          <option value="orbit">{t('editor.cameraOrbit')}</option>
          <option value="top">{t('editor.cameraTop')}</option>
          <option value="walk">{t('editor.cameraWalk')}</option>
        </select>
      </label>
      <label className="inline">
        {t('editor.grid')}{' '}
        <select
          value={gridStep}
          onChange={(e) => {
            actions.setGridStep(Number(e.target.value));
          }}
        >
          {[0, 0.01, 0.05, 0.1, 0.25, 0.5].map((g) => (
            <option key={g} value={g}>
              {g === 0 ? '—' : `${g * 100} cm`}
            </option>
          ))}
        </select>
      </label>
      <label className="inline checkbox">
        <input
          type="checkbox"
          checked={snapToWalls}
          onChange={(e) => {
            actions.setSnapToWalls(e.target.checked);
          }}
        />{' '}
        {t('editor.snapWalls')}
      </label>
      <label className="inline">
        {t('editor.variant')}{' '}
        <select
          value={variantId}
          onChange={(e) => {
            onSwitchVariant(e.target.value);
          }}
        >
          {variants.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="button secondary" onClick={onDuplicateVariant}>
        {t('editor.newVariant')}
      </button>
      {onCompare && (
        <button type="button" className="button secondary" onClick={onCompare}>
          {t('compare.open')}
        </button>
      )}
      <span className={`save-state ${saveState}`} role="status" aria-live="polite">
        {t(`editor.save.${saveState}`)}
      </span>
      {(saveState === 'dirty' || saveState === 'error') && (
        <button type="button" className="button secondary" onClick={onSaveNow}>
          {t('editor.saveNow')}
        </button>
      )}
    </div>
  );
}
