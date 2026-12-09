import {
  addOpening,
  deleteFurniture,
  deleteOpening,
  deleteRoom,
  deleteWall,
  duplicateFurniture,
  FRENCH_WINDOW,
  HEAD_CLEARANCE,
  isFrenchWindow,
  OPENING_DEFAULTS,
  openingTop,
  polygonArea,
  snapToWall,
  updateFurniture,
  updateOpening,
  updateRoom,
  updateWall,
  wallLength,
} from '@hometwin/editor-core';
import type { FurnitureItem, Opening, Room, RoomType, Wall } from '@hometwin/scene-schema';
import { useTranslation } from 'react-i18next';
import { useEditor, useEditorStore } from './context';
import {
  BeamsSection,
  CeilingSection,
  SkylightProps,
  SkylightsSection,
  StairProps,
} from './StructurePanels';
import { NumberField, TextField } from './fields';
import { formatMetres, toDegrees, toRadians } from './viewport';

const ROOM_TYPES: RoomType[] = [
  'living',
  'kitchen',
  'dining',
  'bedroom',
  'bathroom',
  'office',
  'hallway',
  'storage',
  'laundry',
  'balcony',
  'other',
];

function useDispatch() {
  const store = useEditorStore();
  return store.getState().dispatch;
}

function FurnitureProps({ item, label }: { item: FurnitureItem; label: string }) {
  const { t } = useTranslation();
  const store = useEditorStore();
  const dispatch = useDispatch();
  const walls = useEditor(
    (s) => s.history.present.geometry.floors.find((f) => f.id === item.floorId)?.walls ?? [],
  );
  const locked = item.locked === true;
  return (
    <section aria-labelledby="props-furniture">
      <h3 id="props-furniture">
        {t('props.furniture')}: {label}
      </h3>
      <TextField
        label={t('props.label')}
        value={item.label ?? label}
        onCommit={(v) => dispatch(updateFurniture(item.id, { label: v }))}
      />
      <NumberField
        label={t('props.x')}
        value={item.position.x}
        disabled={locked}
        onCommit={(x) => dispatch(updateFurniture(item.id, { position: { ...item.position, x } }))}
      />
      <NumberField
        label={t('props.z')}
        value={item.position.z}
        disabled={locked}
        onCommit={(z) => dispatch(updateFurniture(item.id, { position: { ...item.position, z } }))}
      />
      <NumberField
        label={t('props.rotation')}
        value={toDegrees(item.rotationY)}
        disabled={locked}
        onCommit={(deg) => dispatch(updateFurniture(item.id, { rotationY: toRadians(deg) }))}
      />
      <label className="checkbox">
        <input
          type="checkbox"
          checked={locked}
          onChange={(e) => dispatch(updateFurniture(item.id, { locked: e.target.checked }))}
        />{' '}
        {t('props.locked')}
      </label>
      <div className="button-row">
        <button
          type="button"
          className="button secondary"
          disabled={locked}
          onClick={() => {
            const snap = snapToWall(item, walls, 1.5);
            if (snap)
              dispatch(
                updateFurniture(item.id, {
                  position: { ...item.position, x: snap.position.x, z: snap.position.z },
                  rotationY: snap.rotationY,
                }),
              );
          }}
        >
          {t('props.snap')}
        </button>
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            let id = '';
            if (dispatch(duplicateFurniture(item.id, 0.3, (c) => (id = c))))
              store.getState().select({ kind: 'furniture', id });
          }}
        >
          {t('props.duplicate')}
        </button>
        <button
          type="button"
          className="button danger"
          onClick={() => dispatch(deleteFurniture([item.id]))}
        >
          {t('props.delete')}
        </button>
      </div>
    </section>
  );
}

function WallProps({ wall }: { wall: Wall }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const store = useEditorStore();
  const add = (kind: Opening['kind'], french = false) => {
    const d = french ? FRENCH_WINDOW : OPENING_DEFAULTS[kind];
    const width = Math.min(d.width, wallLength(wall) - 0.2);
    let id = '';
    const ok = dispatch(
      addOpening(
        {
          wallId: wall.id,
          kind,
          offset: Math.max(0, (wallLength(wall) - width) / 2),
          width,
          height: Math.min(d.height, wall.height - d.sillHeight - 0.05),
          sillHeight: d.sillHeight,
        },
        (c) => (id = c),
      ),
    );
    if (ok) store.getState().select({ kind: 'opening', id });
  };
  return (
    <section aria-labelledby="props-wall">
      <h3 id="props-wall">{t('props.wall')}</h3>
      <p>{t('props.length', { value: formatMetres(wallLength(wall)) })}</p>
      <NumberField
        label={t('props.startX')}
        value={wall.start.x}
        onCommit={(x) => dispatch(updateWall(wall.id, { start: { ...wall.start, x } }))}
      />
      <NumberField
        label={t('props.startZ')}
        value={wall.start.z}
        onCommit={(z) => dispatch(updateWall(wall.id, { start: { ...wall.start, z } }))}
      />
      <NumberField
        label={t('props.endX')}
        value={wall.end.x}
        onCommit={(x) => dispatch(updateWall(wall.id, { end: { ...wall.end, x } }))}
      />
      <NumberField
        label={t('props.endZ')}
        value={wall.end.z}
        onCommit={(z) => dispatch(updateWall(wall.id, { end: { ...wall.end, z } }))}
      />
      <NumberField
        label={t('props.thickness')}
        value={wall.thickness}
        min={0.02}
        max={1}
        onCommit={(thickness) => dispatch(updateWall(wall.id, { thickness }))}
      />
      <NumberField
        label={t('props.height')}
        value={wall.height}
        min={1}
        max={10}
        onCommit={(height) => dispatch(updateWall(wall.id, { height }))}
      />
      <div className="button-row">
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            add('door');
          }}
        >
          {t('props.addDoor')}
        </button>
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            add('window');
          }}
        >
          {t('props.addWindow')}
        </button>
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            add('window', true);
          }}
        >
          {t('props.addFrenchWindow')}
        </button>
        <button
          type="button"
          className="button danger"
          onClick={() => dispatch(deleteWall(wall.id))}
        >
          {t('props.delete')}
        </button>
      </div>
    </section>
  );
}

const OPENING_CHOICES = ['door', 'window', 'frenchWindow', 'passage'] as const;
type OpeningChoice = (typeof OPENING_CHOICES)[number];

/**
 * The change for a choice in the opening kind list. A French window (M9) is a window down to the
 * floor; switching to or from it also moves the sill and the height to sensible values.
 */
export function openingChoice(
  choice: OpeningChoice,
  opening: Pick<Opening, 'kind' | 'sillHeight' | 'height'>,
  wallHeight: number,
): Partial<Pick<Opening, 'kind' | 'sillHeight' | 'height'>> {
  if (choice === 'frenchWindow') {
    return {
      kind: 'window',
      sillHeight: 0,
      height: Math.round(Math.min(FRENCH_WINDOW.height, wallHeight - 0.05) * 1000) / 1000,
    };
  }
  if (choice === 'window' && isFrenchWindow(opening)) {
    const d = OPENING_DEFAULTS.window;
    return { kind: 'window', sillHeight: d.sillHeight, height: d.height };
  }
  return { kind: choice };
}

function OpeningProps({ opening }: { opening: Opening }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const wallHeight = useEditor(
    (s) =>
      s.history.present.geometry.floors.flatMap((f) => f.walls).find((w) => w.id === opening.wallId)
        ?.height ?? 2.7,
  );
  // Lowest wall top over the opening: lower than the wall under a sloped ceiling (M10).
  const top = useEditor((s) => {
    const floor = s.history.present.geometry.floors.find((f) =>
      f.openings.some((o) => o.id === opening.id),
    );
    return floor ? openingTop(floor, opening) : Infinity;
  });
  const underSlope = Number.isFinite(top) && top < wallHeight - 1e-6;
  const above = opening.sillHeight + opening.height > top - HEAD_CLEARANCE + 1e-6;
  return (
    <section aria-labelledby="props-opening">
      <h3 id="props-opening">{t('props.opening')}</h3>
      <div className="field">
        <label htmlFor="opening-kind">{t('props.kind')}</label>
        <select
          id="opening-kind"
          value={isFrenchWindow(opening) ? 'frenchWindow' : opening.kind}
          onChange={(e) => {
            const v = e.target.value as OpeningChoice;
            dispatch(updateOpening(opening.id, openingChoice(v, opening, wallHeight)));
          }}
        >
          {OPENING_CHOICES.map((k) => (
            <option key={k} value={k}>
              {t(`props.${k}`)}
            </option>
          ))}
        </select>
      </div>
      <NumberField
        label={t('props.offset')}
        value={opening.offset}
        min={0}
        onCommit={(offset) => dispatch(updateOpening(opening.id, { offset }))}
      />
      <NumberField
        label={t('props.width')}
        value={opening.width}
        min={0.2}
        onCommit={(width) => dispatch(updateOpening(opening.id, { width }))}
      />
      <NumberField
        label={t('props.height')}
        value={opening.height}
        min={0.2}
        onCommit={(height) => dispatch(updateOpening(opening.id, { height }))}
      />
      <NumberField
        label={t('props.sill')}
        value={opening.sillHeight}
        min={0}
        onCommit={(sillHeight) => dispatch(updateOpening(opening.id, { sillHeight }))}
      />
      {underSlope && !above && (
        <p className="hint" data-testid="opening-limit">
          {t('props.openingLimit', { value: formatMetres(top - HEAD_CLEARANCE) })}
        </p>
      )}
      {above && (
        <div role="alert" className="warning" data-testid="opening-above-ceiling">
          <p>{t('props.openingAboveCeiling', { value: formatMetres(top - HEAD_CLEARANCE) })}</p>
          <button
            type="button"
            className="button"
            onClick={() => dispatch(updateOpening(opening.id, {}))}
          >
            {t('props.fitOpening')}
          </button>
        </div>
      )}
      <button
        type="button"
        className="button danger"
        onClick={() => dispatch(deleteOpening(opening.id))}
      >
        {t('props.delete')}
      </button>
    </section>
  );
}

function RoomProps({ room }: { room: Room }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  return (
    <section aria-labelledby="props-room">
      <h3 id="props-room">{t('props.room')}</h3>
      <p>{t('props.area', { value: polygonArea(room.outline).toFixed(2) })}</p>
      <TextField
        label={t('props.name')}
        value={room.name}
        onCommit={(name) => dispatch(updateRoom(room.id, { name }))}
      />
      <div className="field">
        <label htmlFor="room-type">{t('props.type')}</label>
        <select
          id="room-type"
          value={room.type}
          onChange={(e) => dispatch(updateRoom(room.id, { type: e.target.value as RoomType }))}
        >
          {ROOM_TYPES.map((rt) => (
            <option key={rt} value={rt}>
              {t(`roomTypes.${rt}`)}
            </option>
          ))}
        </select>
      </div>
      <CeilingSection room={room} />
      <BeamsSection room={room} />
      <SkylightsSection room={room} />
      <button type="button" className="button danger" onClick={() => dispatch(deleteRoom(room.id))}>
        {t('props.delete')}
      </button>
    </section>
  );
}

export function PropertiesPanel({ labelFor }: { labelFor: (item: FurnitureItem) => string }) {
  const { t } = useTranslation();
  const store = useEditorStore();
  const scene = useEditor((s) => s.history.present);
  const selection = useEditor((s) => s.selection);
  const floorId = useEditor((s) => s.floorId);
  const floor = scene.geometry.floors.find((f) => f.id === floorId) ?? scene.geometry.floors[0];
  let body;
  if (selection?.kind === 'furniture') {
    const item = scene.variant.furniture.find((f) => f.id === selection.id);
    if (item) body = <FurnitureProps item={item} label={labelFor(item)} />;
  } else if (selection?.kind === 'wall') {
    const wall = floor.walls.find((w) => w.id === selection.id);
    if (wall) body = <WallProps wall={wall} />;
  } else if (selection?.kind === 'opening') {
    const opening = floor.openings.find((o) => o.id === selection.id);
    if (opening) body = <OpeningProps opening={opening} />;
  } else if (selection?.kind === 'room') {
    const room = floor.rooms.find((r) => r.id === selection.id);
    if (room) body = <RoomProps room={room} />;
  } else if (selection?.kind === 'stair') {
    const stair = (floor.stairs ?? []).find((st) => st.id === selection.id);
    if (stair) body = <StairProps stair={stair} floor={floor} />;
  } else if (selection?.kind === 'skylight') {
    const room = floor.rooms.find((r) => (r.skylights ?? []).some((k) => k.id === selection.id));
    const sky = room?.skylights?.find((k) => k.id === selection.id);
    if (room && sky) body = <SkylightProps skylight={sky} room={room} />;
  }
  const select = store.getState().select;
  return (
    <aside className="panel" aria-labelledby="props-title">
      <h2 id="props-title">{t('props.title')}</h2>
      {body ?? <p className="hint">{t('props.nothing')}</p>}
      {/* Keyboard-accessible object list: everything in the plan is selectable from here. */}
      <details className="objects" open>
        <summary>
          {t('props.room')} / {t('props.wall')} / {t('props.furniture')}
        </summary>
        <ul>
          {floor.rooms.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className="link"
                aria-pressed={selection?.id === r.id}
                onClick={() => {
                  select({ kind: 'room', id: r.id });
                }}
              >
                {r.name}
              </button>
            </li>
          ))}
          {(floor.stairs ?? []).map((st, i) => (
            <li key={st.id}>
              <button
                type="button"
                className="link"
                aria-pressed={selection?.id === st.id}
                onClick={() => {
                  select({ kind: 'stair', id: st.id });
                }}
              >
                {t('stair.title')} {i + 1}
              </button>
            </li>
          ))}
          {floor.walls.map((w, i) => (
            <li key={w.id}>
              <button
                type="button"
                className="link"
                aria-pressed={selection?.id === w.id}
                onClick={() => {
                  select({ kind: 'wall', id: w.id });
                }}
              >
                {t('props.wall')} {i + 1} ({formatMetres(wallLength(w))})
              </button>
            </li>
          ))}
          {floor.openings.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                className="link"
                aria-pressed={selection?.id === o.id}
                onClick={() => {
                  select({ kind: 'opening', id: o.id });
                }}
              >
                {t(`props.${o.kind}`)} {formatMetres(o.width)}
              </button>
            </li>
          ))}
          {scene.variant.furniture
            .filter((f) => f.floorId === floor.id)
            .map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  className="link"
                  aria-pressed={selection?.id === f.id}
                  onClick={() => {
                    select({ kind: 'furniture', id: f.id });
                  }}
                >
                  {labelFor(f)}
                </button>
              </li>
            ))}
        </ul>
      </details>
    </aside>
  );
}
