import {
  assetName,
  CATEGORIES,
  filterAssets,
  STYLES,
  type CatalogAsset,
  type Category,
  type StyleTag,
} from '@hometwin/catalog';
import { addFurniture, centroid, findCollisions, roomAt, type P2 } from '@hometwin/editor-core';
import type { HomeScene } from '@hometwin/scene-schema';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { assetUrl } from './catalog';
import { useEditorStore } from './context';

/**
 * Where to drop a new item: centre of the selected room, else of the first room, else the origin;
 * then nudged along a spiral until it does not collide (best effort, the user adjusts anyway).
 */
export function placementFor(
  scene: HomeScene,
  floorId: string,
  asset: CatalogAsset,
  selectedRoomId?: string,
): P2 {
  const floor = scene.geometry.floors.find((f) => f.id === floorId);
  const room = floor?.rooms.find((r) => r.id === selectedRoomId) ?? floor?.rooms[0];
  const base = room ? centroid(room.outline) : { x: 0, z: 0 };
  for (let i = 0; i < 24; i++) {
    const a = i * 2.4;
    const r = 0.35 * Math.sqrt(i);
    const p = {
      x: Math.round((base.x + r * Math.cos(a)) * 100) / 100,
      z: Math.round((base.z + r * Math.sin(a)) * 100) / 100,
    };
    const probe: HomeScene = {
      ...scene,
      variant: {
        ...scene.variant,
        furniture: [
          ...scene.variant.furniture,
          {
            id: '__probe',
            assetId: asset.id,
            floorId,
            position: { x: p.x, y: 0, z: p.z },
            rotationY: 0,
            scale: { x: 1, y: 1, z: 1 },
            dimensions: asset.dimensions,
          },
        ],
      },
    };
    if (!findCollisions(probe).some((c) => c.a === '__probe' || c.b === '__probe')) return p;
  }
  return base;
}

/** Height of a new piece's bottom: its catalogue elevation (wall units, radiators, M9), else
 *  1.4 m for other wall pieces (mirrors) and the floor for the rest. */
export function mountHeight(asset: Pick<CatalogAsset, 'placement' | 'elevation'>): number {
  return asset.elevation ?? (asset.placement === 'wall' ? 1.4 : 0);
}

export function CatalogPanel({ assets }: { assets: readonly CatalogAsset[] }) {
  const { t, i18n } = useTranslation();
  const store = useEditorStore();
  const searchId = useId();
  const nameOf = (a: CatalogAsset) => assetName(a, i18n.language);
  const [text, setText] = useState('');
  const [category, setCategory] = useState<Category | ''>('');
  const [style, setStyle] = useState<StyleTag | ''>('');
  const visible = filterAssets(assets, { text, category, style });

  const add = (asset: CatalogAsset) => {
    const s = store.getState();
    const scene = s.history.present;
    const selectedRoom = s.selection?.kind === 'room' ? s.selection.id : undefined;
    const p = placementFor(scene, s.floorId, asset, selectedRoom);
    const roomId = roomAt(scene, s.floorId, p);
    let id = '';
    const ok = s.dispatch(
      addFurniture(
        {
          assetId: asset.id,
          floorId: s.floorId,
          ...(roomId ? { roomId } : {}),
          label: nameOf(asset),
          position: { x: p.x, y: mountHeight(asset), z: p.z },
          dimensions: asset.dimensions,
        },
        (c) => (id = c),
      ),
    );
    if (ok) s.select({ kind: 'furniture', id });
  };

  return (
    <section className="panel catalog" aria-labelledby="catalog-title">
      <h2 id="catalog-title">{t('catalog.title')}</h2>
      <div className="field">
        <label htmlFor={searchId}>{t('catalog.search')}</label>
        <input
          id={searchId}
          type="search"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
          }}
        />
      </div>
      <div className="field-row">
        <label>
          {t('catalog.category')}
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as Category | '');
            }}
          >
            <option value="">{t('catalog.all')}</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`categories.${c}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('catalog.style')}
          <select
            value={style}
            onChange={(e) => {
              setStyle(e.target.value as StyleTag | '');
            }}
          >
            <option value="">{t('catalog.all')}</option>
            {STYLES.map((s) => (
              <option key={s} value={s}>
                {t(`styles.${s}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {visible.length === 0 && <p className="hint">{t('catalog.empty')}</p>}
      <ul className="catalog-list">
        {visible.map((a) => (
          <li key={a.id} className="catalog-item">
            {a.files.thumbnail ? (
              <img src={assetUrl(a.files.thumbnail)} alt="" width={56} height={56} loading="lazy" />
            ) : (
              <span className="thumb-placeholder" aria-hidden="true" />
            )}
            <div>
              <strong>{nameOf(a)}</strong>
              <small>
                {t('catalog.size', {
                  x: a.dimensions.x.toFixed(2),
                  z: a.dimensions.z.toFixed(2),
                  y: a.dimensions.y.toFixed(2),
                })}
              </small>
            </div>
            <button
              type="button"
              className="button secondary"
              aria-label={t('catalog.add', { name: nameOf(a) })}
              onClick={() => {
                add(a);
              }}
            >
              +
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
