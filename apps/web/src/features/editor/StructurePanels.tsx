import {
  addFloor,
  addSkylight,
  addStair,
  beamsAcross,
  ceilingMetrics,
  centroid,
  deleteFloor,
  deleteSkylight,
  deleteStair,
  duplicateFloor,
  flatCeiling,
  gableCeiling,
  placeStair,
  ridgeBeam,
  setBeams,
  shedCeiling,
  SKYLIGHT_SIZES,
  skylightIssues,
  stairGeometry,
  stairIssues,
  stairRise,
  suggestedSteps,
  updateFloor,
  updateRoom,
  updateSkylight,
  updateStair,
} from '@hometwin/editor-core';
import type { Ceiling, Floor, Room, Skylight, Stair } from '@hometwin/scene-schema';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import '../../i18n/structures';
import { useEditor, useEditorStore } from './context';
import { NumberField, TextField } from './fields';

/**
 * M6 panels: ceiling presets and attic figures, exposed beams, skylights, stairs and floors.
 * Every change is an ordinary undoable command; the maths lives in editor-core.
 */

const DEG = 180 / Math.PI;
const round2 = (v: number) => Math.round(v * 100) / 100;
const fmt = (v: number, unit: string) => `${v.toFixed(2).replace('.', ',')} ${unit}`;

/** Compass directions on the plan (north = top = −Z, ADR 0003) and their angles. */
const DIRECTIONS = { east: 0, south: Math.PI / 2, west: Math.PI, north: -Math.PI / 2 } as const;
type Direction = keyof typeof DIRECTIONS;
const directionOf = (angle: number): Direction =>
  (Object.entries(DIRECTIONS) as [Direction, number][]).reduce((best, [d, a]) =>
    Math.abs(Math.atan2(Math.sin(angle - a), Math.cos(angle - a))) <
    Math.abs(
      Math.atan2(Math.sin(angle - DIRECTIONS[best[0]]), Math.cos(angle - DIRECTIONS[best[0]])),
    )
      ? [d, a]
      : best,
  )[0];

function useDispatch() {
  const store = useEditorStore();
  return (c: Parameters<ReturnType<typeof store.getState>['dispatch']>[0]) =>
    store.getState().dispatch(c);
}

function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value}
        onChange={(e) => {
          onChange(e.target.value as T);
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

// -------------------------------------------------------------------------------- ceiling

export function CeilingSection({ room }: { room: Room }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const c = room.ceiling;
  const p = c.preset;
  const set = (ceiling: Ceiling) => dispatch(updateRoom(room.id, { ceiling }));
  const m = ceilingMetrics(c, room.outline);
  const kindOptions = (['flat', 'shed', 'gable'] as const).map((k) => ({
    value: k,
    label: t(`ceiling.kind.${k}`),
  }));
  const changeKind = (kind: 'flat' | 'shed' | 'gable') => {
    const top = round2(m.maxHeight);
    if (kind === 'flat') set(flatCeiling(Math.max(top, 2.4)));
    if (kind === 'shed') set(shedCeiling(room.outline, 1.2, Math.max(top, 2.7), DIRECTIONS.south));
    if (kind === 'gable') set(gableCeiling(room.outline, 1.2, Math.max(top, 3), 0));
  };
  const dirOptions = (Object.keys(DIRECTIONS) as Direction[]).map((d) => ({
    value: d,
    label: t(`ceiling.dir.${d}`),
  }));
  return (
    <section className="subpanel" aria-label={t('ceiling.title')}>
      <h3>{t('ceiling.title')}</h3>
      {p.kind === 'custom' ? (
        <p className="hint">{t('ceiling.custom', { count: c.planes.length })}</p>
      ) : (
        <Select
          label={t('ceiling.shape')}
          value={p.kind}
          options={kindOptions}
          onChange={changeKind}
        />
      )}
      {p.kind === 'flat' && (
        <NumberField
          label={t('props.ceiling')}
          value={p.height}
          min={1.8}
          max={10}
          onCommit={(h) => set(flatCeiling(h))}
        />
      )}
      {p.kind === 'shed' && (
        <>
          <NumberField
            label={t('ceiling.low')}
            value={p.lowHeight}
            min={0.3}
            max={10}
            onCommit={(v) => set(shedCeiling(room.outline, v, p.highHeight, p.riseAngle))}
          />
          <NumberField
            label={t('ceiling.high')}
            value={p.highHeight}
            min={0.3}
            max={10}
            onCommit={(v) => set(shedCeiling(room.outline, p.lowHeight, v, p.riseAngle))}
          />
          <Select
            label={t('ceiling.risesTowards')}
            value={directionOf(p.riseAngle)}
            options={dirOptions}
            onChange={(d) =>
              set(shedCeiling(room.outline, p.lowHeight, p.highHeight, DIRECTIONS[d]))
            }
          />
        </>
      )}
      {p.kind === 'gable' && (
        <>
          <NumberField
            label={t('ceiling.eave')}
            value={p.eaveHeight}
            min={0.3}
            max={10}
            onCommit={(v) =>
              set(gableCeiling(room.outline, v, p.ridgeHeight, p.ridgeAngle, p.ridgeOffset))
            }
          />
          <NumberField
            label={t('ceiling.ridge')}
            value={p.ridgeHeight}
            min={0.5}
            max={12}
            onCommit={(v) =>
              set(gableCeiling(room.outline, p.eaveHeight, v, p.ridgeAngle, p.ridgeOffset))
            }
          />
          <Select
            label={t('ceiling.ridgeRuns')}
            value={Math.abs(Math.sin(p.ridgeAngle)) > 0.5 ? 'ns' : 'ew'}
            options={[
              { value: 'ew', label: t('ceiling.ridgeEW') },
              { value: 'ns', label: t('ceiling.ridgeNS') },
            ]}
            onChange={(v) =>
              set(
                gableCeiling(
                  room.outline,
                  p.eaveHeight,
                  p.ridgeHeight,
                  v === 'ns' ? Math.PI / 2 : 0,
                  p.ridgeOffset,
                ),
              )
            }
          />
          <NumberField
            label={t('ceiling.ridgeOffset')}
            value={Math.round(p.ridgeOffset * 100)}
            min={-50}
            max={50}
            onCommit={(v) =>
              set(gableCeiling(room.outline, p.eaveHeight, p.ridgeHeight, p.ridgeAngle, v / 100))
            }
          />
        </>
      )}
      <dl className="metrics">
        <dt>{t('ceiling.floorArea')}</dt>
        <dd>{fmt(m.floorArea, 'm²')}</dd>
        <dt>{t('ceiling.areaAbove', { h: '1,50' })}</dt>
        <dd>{fmt(m.areaAbove, 'm²')}</dd>
        <dt>{t('ceiling.average')}</dt>
        <dd>{fmt(m.averageHeight, 'm')}</dd>
        <dt>{t('ceiling.minMax')}</dt>
        <dd>
          {fmt(m.minHeight, 'm')} – {fmt(m.maxHeight, 'm')}
        </dd>
        <dt>{t('ceiling.volume')}</dt>
        <dd>{fmt(m.volume, 'm³')}</dd>
      </dl>
      <p className="hint">{t('ceiling.metricsNote')}</p>
    </section>
  );
}

// -------------------------------------------------------------------------------- beams

export function BeamsSection({ room }: { room: Room }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const p = room.ceiling.preset;
  const across =
    p.kind === 'gable' ? p.ridgeAngle + Math.PI / 2 : p.kind === 'shed' ? p.riseAngle : 0;
  const [dir, setDir] = useState<'slope' | 'ew' | 'ns'>(p.kind === 'flat' ? 'ns' : 'slope');
  const [spacing, setSpacing] = useState(0.6);
  const [w, setW] = useState(0.12);
  const [h, setH] = useState(0.2);
  const [ridge, setRidge] = useState(p.kind === 'gable');
  const ridgeId = useId();
  const count = room.beams?.length ?? 0;
  const generate = () => {
    const angle = dir === 'slope' ? across : dir === 'ew' ? 0 : Math.PI / 2;
    const size = { width: w, height: h };
    const tmp = (n: number) => `tmp-${n}`;
    const beams = [
      ...(ridge ? ridgeBeam(room, { width: w * 1.4, height: h * 1.2 }, tmp) : []),
      ...beamsAcross(room, angle, spacing, size, tmp),
    ].map(({ id: _id, ...b }) => b);
    dispatch(setBeams(room.id, beams, t('beams.generate')));
  };
  return (
    <section className="subpanel" aria-label={t('beams.title')}>
      <h3>{t('beams.title')}</h3>
      <p className="hint">{t('beams.count', { count })}</p>
      <Select
        label={t('beams.direction')}
        value={dir}
        options={[
          ...(p.kind === 'flat' ? [] : [{ value: 'slope' as const, label: t('beams.alongSlope') }]),
          { value: 'ew', label: t('beams.ew') },
          { value: 'ns', label: t('beams.ns') },
        ]}
        onChange={setDir}
      />
      <NumberField
        label={t('beams.spacing')}
        value={spacing}
        min={0.2}
        max={5}
        onCommit={setSpacing}
      />
      <NumberField label={t('beams.width')} value={w} min={0.04} max={0.5} onCommit={setW} />
      <NumberField label={t('beams.height')} value={h} min={0.04} max={0.6} onCommit={setH} />
      {p.kind === 'gable' && (
        <div className="check-row">
          <input
            id={ridgeId}
            type="checkbox"
            checked={ridge}
            onChange={(e) => {
              setRidge(e.target.checked);
            }}
          />
          <label htmlFor={ridgeId}>{t('beams.ridge')}</label>
        </div>
      )}
      <p className="actions">
        <button type="button" className="button secondary" onClick={generate}>
          {count ? t('beams.regenerate') : t('beams.generate')}
        </button>
        {count > 0 && (
          <button
            type="button"
            className="button secondary"
            onClick={() => dispatch(setBeams(room.id, [], t('beams.remove')))}
          >
            {t('beams.remove')}
          </button>
        )}
      </p>
    </section>
  );
}

// -------------------------------------------------------------------------------- skylights

export function SkylightsSection({ room }: { room: Room }) {
  const { t } = useTranslation();
  const store = useEditorStore();
  const [size, setSize] = useState(3); // 78 × 118
  const add = () => {
    const s = SKYLIGHT_SIZES[size] ?? { width: 0.78, length: 1.18 };
    const c = centroid(room.outline);
    // On a gable the centroid is on the ridge: move half-way down the slope.
    const p = room.ceiling.preset;
    const shift =
      p.kind === 'gable'
        ? { x: Math.cos(p.ridgeAngle + Math.PI / 2), z: Math.sin(p.ridgeAngle + Math.PI / 2) }
        : { x: 0, z: 0 };
    const k = p.kind === 'gable' ? s.length : 0;
    const spec = {
      center: { x: c.x - shift.x * k, z: c.z - shift.z * k },
      ...s,
      rotation: p.kind === 'gable' ? p.ridgeAngle : 0,
    };
    let id = '';
    if (store.getState().dispatch(addSkylight(room.id, spec, (x) => (id = x)))) {
      store.getState().select({ kind: 'skylight', id });
    }
  };
  return (
    <section className="subpanel" aria-label={t('skylight.title')}>
      <h3>{t('skylight.title')}</h3>
      <ul className="plain">
        {(room.skylights ?? []).map((s, i) => (
          <li key={s.id}>
            <button
              type="button"
              className="link"
              onClick={() => {
                store.getState().select({ kind: 'skylight', id: s.id });
              }}
            >
              {t('skylight.item', {
                n: i + 1,
                w: Math.round(s.width * 100),
                l: Math.round(s.length * 100),
              })}
            </button>
          </li>
        ))}
      </ul>
      <Select
        label={t('skylight.size')}
        value={String(size)}
        options={SKYLIGHT_SIZES.map((s, i) => ({
          value: String(i),
          label: `${Math.round(s.width * 100)} × ${Math.round(s.length * 100)} cm`,
        }))}
        onChange={(v) => {
          setSize(Number(v));
        }}
      />
      <button type="button" className="button secondary" onClick={add}>
        {t('skylight.add')}
      </button>
    </section>
  );
}

export function SkylightProps({ skylight, room }: { skylight: Skylight; room: Room }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const issues = skylightIssues(room, skylight);
  const upd = (patch: Partial<Skylight>) => dispatch(updateSkylight(skylight.id, patch));
  return (
    <section aria-label={t('skylight.title')}>
      <h3>{t('skylight.title')}</h3>
      <p className="hint">{room.name}</p>
      <NumberField
        label="X (m)"
        value={skylight.center.x}
        min={-1000}
        max={1000}
        onCommit={(x) => upd({ center: { ...skylight.center, x } })}
      />
      <NumberField
        label="Z (m)"
        value={skylight.center.z}
        min={-1000}
        max={1000}
        onCommit={(z) => upd({ center: { ...skylight.center, z } })}
      />
      <NumberField
        label={t('skylight.width')}
        value={skylight.width}
        min={0.3}
        max={5}
        onCommit={(width) => upd({ width })}
      />
      <NumberField
        label={t('skylight.length')}
        value={skylight.length}
        min={0.3}
        max={5}
        onCommit={(length) => upd({ length })}
      />
      <NumberField
        label={t('props.rotation')}
        value={Math.round(skylight.rotation * DEG)}
        min={-180}
        max={180}
        onCommit={(d) => upd({ rotation: d / DEG })}
      />
      {issues.map((i) => (
        <p key={i} className="warning">
          {t(`skylight.issue.${i}`)}
        </p>
      ))}
      <button
        type="button"
        className="button danger"
        onClick={() => dispatch(deleteSkylight(skylight.id))}
      >
        {t('props.delete')}
      </button>
    </section>
  );
}

// -------------------------------------------------------------------------------- stairs

export function StairProps({ stair, floor }: { stair: Stair; floor: Floor }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const scene = useEditor((s) => s.history.present);
  const upd = (patch: Partial<Stair>) => dispatch(updateStair(stair.id, patch));
  let rise: number;
  try {
    rise = stairRise(scene, floor, stair);
  } catch {
    rise = 0; // target floor missing or not higher: no geometry, the select below shows it
  }
  const g = rise > 0 ? stairGeometry(stair, rise) : undefined;
  const higher = scene.geometry.floors.filter((f) => f.elevation > floor.elevation);
  return (
    <section aria-label={t('stair.title')}>
      <h3>{t('stair.title')}</h3>
      <Select
        label={t('stair.kind')}
        value={stair.kind}
        options={(['straight', 'l', 'u', 'spiral'] as const).map((k) => ({
          value: k,
          label: t(`stair.kinds.${k}`),
        }))}
        onChange={(kind) => upd({ kind })}
      />
      <Select
        label={t('stair.to')}
        value={stair.toFloorId}
        options={higher.map((f) => ({ value: f.id, label: f.name }))}
        onChange={(toFloorId) => upd({ toFloorId })}
      />
      <NumberField
        label={t('stair.width')}
        value={stair.width}
        min={0.5}
        max={3}
        onCommit={(width) => upd({ width })}
      />
      <NumberField
        label={stair.kind === 'spiral' ? t('stair.diameter') : t('stair.run')}
        value={stair.run}
        min={0.8}
        max={20}
        onCommit={(run) => upd({ run })}
      />
      <NumberField
        label={t('stair.steps')}
        value={stair.steps}
        min={2}
        max={40}
        onCommit={(steps) => upd({ steps: Math.round(steps) })}
      />
      {stair.kind !== 'straight' && (
        <Select
          label={t('stair.turn')}
          value={stair.turn}
          options={[
            { value: 'left', label: t('stair.left') },
            { value: 'right', label: t('stair.right') },
          ]}
          onChange={(turn) => upd({ turn })}
        />
      )}
      <NumberField
        label={t('props.rotation')}
        value={Math.round(stair.rotation * DEG)}
        min={-180}
        max={180}
        onCommit={(d) => upd({ rotation: d / DEG })}
      />
      <NumberField
        label="X (m)"
        value={stair.origin.x}
        min={-1000}
        max={1000}
        onCommit={(x) => upd({ origin: { ...stair.origin, x } })}
      />
      <NumberField
        label="Z (m)"
        value={stair.origin.z}
        min={-1000}
        max={1000}
        onCommit={(z) => upd({ origin: { ...stair.origin, z } })}
      />
      {g && (
        <>
          <p className="hint">
            {t('stair.figures', {
              riser: Math.round(g.riser * 1000) / 10,
              tread: Math.round(g.tread * 1000) / 10,
              blondel: Math.round(g.blondel * 1000) / 10,
            })}
          </p>
          {stair.steps !== suggestedSteps(rise) && (
            <p className="hint">{t('stair.suggested', { n: suggestedSteps(rise) })}</p>
          )}
          {stairIssues(g, stair.width).map((i) => (
            <p key={i} className="warning">
              {t(`stair.issue.${i}`)}
            </p>
          ))}
        </>
      )}
      <button
        type="button"
        className="button danger"
        onClick={() => dispatch(deleteStair(stair.id))}
      >
        {t('props.delete')}
      </button>
    </section>
  );
}

// -------------------------------------------------------------------------------- floors

export function FloorsPanel() {
  const { t } = useTranslation();
  const store = useEditorStore();
  const scene = useEditor((s) => s.history.present);
  const floorId = useEditor((s) => s.floorId);
  const [confirm, setConfirm] = useState(false);
  const floors = [...scene.geometry.floors].sort((a, b) => b.level - a.level);
  const current = scene.geometry.floors.find((f) => f.id === floorId) ?? floors[0];
  const above = [...scene.geometry.floors]
    .filter((f) => current && f.elevation > current.elevation)
    .sort((a, b) => a.elevation - b.elevation)[0];
  const s = () => store.getState();
  const add = () => {
    let id = '';
    if (
      s().dispatch(
        addFloor(
          { name: t('floors.newName', { n: scene.geometry.floors.length }) },
          (x) => (id = x),
        ),
      )
    ) {
      s().setFloor(id);
    }
  };
  const duplicate = () => {
    if (!current) return;
    let id = '';
    if (
      s().dispatch(
        duplicateFloor(current.id, t('floors.copyName', { name: current.name }), (x) => (id = x)),
      )
    ) {
      s().setFloor(id);
    }
  };
  const addStairUp = () => {
    if (!current || !above) return;
    const rise = above.elevation - current.elevation;
    const steps = suggestedSteps(rise);
    const spec = {
      kind: 'straight' as const,
      toFloorId: above.id,
      width: 0.9,
      run: round2(steps * 0.27),
      steps,
      turn: 'right' as const,
    };
    // Inside a room, turned so the whole flight fits (the user moves it from there).
    const at = placeStair(current.rooms, spec, rise);
    let id = '';
    const ok = s().dispatch(addStair(current.id, { ...spec, ...at }, (x) => (id = x)));
    if (ok) s().select({ kind: 'stair', id });
  };
  return (
    <section className="panel" aria-labelledby="floors-title">
      <h2 id="floors-title">{t('floors.title')}</h2>
      <div role="radiogroup" aria-label={t('floors.title')} className="floor-list">
        {floors.map((f) => (
          <button
            key={f.id}
            type="button"
            role="radio"
            aria-checked={f.id === current?.id}
            className={`button ${f.id === current?.id ? '' : 'secondary'}`}
            onClick={() => {
              s().setFloor(f.id);
            }}
          >
            {f.name}
          </button>
        ))}
      </div>
      {current && (
        <>
          <TextField
            label={t('floors.name')}
            value={current.name}
            onCommit={(name) => s().dispatch(updateFloor(current.id, { name }))}
          />
          <NumberField
            label={t('floors.elevation')}
            value={current.elevation}
            min={-50}
            max={500}
            onCommit={(elevation) => s().dispatch(updateFloor(current.id, { elevation }))}
          />
        </>
      )}
      <p className="actions">
        <button type="button" className="button secondary" onClick={add}>
          {t('floors.add')}
        </button>
        <button type="button" className="button secondary" onClick={duplicate}>
          {t('floors.duplicate')}
        </button>
        {above && (
          <button type="button" className="button secondary" onClick={addStairUp}>
            {t('floors.addStair', { name: above.name })}
          </button>
        )}
        {scene.geometry.floors.length > 1 &&
          current &&
          (confirm ? (
            <button
              type="button"
              className="button danger"
              onClick={() => {
                setConfirm(false);
                s().dispatch(deleteFloor(current.id));
              }}
            >
              {t('floors.confirmDelete', { name: current.name })}
            </button>
          ) : (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setConfirm(true);
              }}
            >
              {t('floors.delete')}
            </button>
          ))}
      </p>
    </section>
  );
}
