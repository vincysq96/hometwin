import {
  addRectRoom,
  nextRoomOrigin,
  parseRoomsText,
  roomsFromParsed,
} from '@hometwin/editor-core';
import { useId, useMemo, useState, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useEditorStore } from './context';
import { NumberField } from './fields';

export function RoomsPanel() {
  const { t } = useTranslation();
  const store = useEditorStore();
  const textId = useId();
  const [text, setText] = useState('');
  const parsed = useMemo(() => parseRoomsText(text), [text]);
  const [rect, setRect] = useState({ width: 4, depth: 3, height: 2.7 });

  const addParsed = (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const s = store.getState();
    if (parsed.rooms.length && s.dispatch(roomsFromParsed(parsed.rooms, s.floorId))) setText('');
  };

  const addRect = () => {
    const s = store.getState();
    s.dispatch(
      addRectRoom({
        floorId: s.floorId,
        name: t('roomTypes.other'),
        type: 'other',
        origin: nextRoomOrigin(s.history.present, s.floorId),
        ...rect,
      }),
    );
  };

  return (
    <section className="panel" aria-labelledby="rooms-title">
      <h2 id="rooms-title">{t('rooms.title')}</h2>
      <form onSubmit={addParsed}>
        <label htmlFor={textId}>{t('rooms.fromText')}</label>
        <textarea
          id={textId}
          rows={4}
          maxLength={5000}
          value={text}
          placeholder={t('rooms.placeholder')}
          onChange={(e) => {
            setText(e.target.value);
          }}
        />
        {text.trim() && (
          <div aria-live="polite">
            {parsed.rooms.length === 0 ? (
              <p className="hint">{t('rooms.none')}</p>
            ) : (
              <ul className="parsed">
                {parsed.rooms.map((r, i) => (
                  <li key={i}>
                    {t('rooms.summary', { name: r.name, width: r.width, depth: r.depth })}
                  </li>
                ))}
              </ul>
            )}
            {parsed.warnings.map((w, i) => (
              <p key={i} className="warning">
                {w}
              </p>
            ))}
          </div>
        )}
        <button type="submit" className="button" disabled={parsed.rooms.length === 0}>
          {t('rooms.add', { count: parsed.rooms.length })}
        </button>
      </form>
      <details>
        <summary>{t('rooms.rect')}</summary>
        <NumberField
          label={t('rooms.width')}
          value={rect.width}
          min={0.5}
          max={50}
          onCommit={(width) => {
            setRect((r) => ({ ...r, width }));
          }}
        />
        <NumberField
          label={t('rooms.depth')}
          value={rect.depth}
          min={0.5}
          max={50}
          onCommit={(depth) => {
            setRect((r) => ({ ...r, depth }));
          }}
        />
        <NumberField
          label={t('rooms.height')}
          value={rect.height}
          min={1.8}
          max={10}
          onCommit={(height) => {
            setRect((r) => ({ ...r, height }));
          }}
        />
        <button type="button" className="button secondary" onClick={addRect}>
          {t('rooms.addRect')}
        </button>
      </details>
    </section>
  );
}
