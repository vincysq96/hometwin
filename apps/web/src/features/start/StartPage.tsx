import {
  interpretSketch,
  parseRoomsText,
  roomsFromParsed,
  sketchCommand,
  strokesToSegments,
  type P2,
  type SketchProposal,
} from '@hometwin/editor-core';
import type { ReconstructionOut } from '@hometwin/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import i18n from 'i18next';
import { Brush, FileImage, Images, PenLine, Square } from 'lucide-react';
import { useId, useMemo, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import en from '../../i18n/start/en.json';
import it from '../../i18n/start/it.json';
import { homesQueryKey } from '../homes/homes';
import { DRAWING_TYPES, DrawingFileError, drawingPicture } from './drawing-file';
import { FreehandCanvas } from './FreehandCanvas';
import { readPlanResult } from './plan-result';
import { SketchReview } from './SketchReview';
import { buildHome, httpStartApi, waitForJob, type StartApi } from './start-api';

// The wizard's strings ship with its lazy chunk.
i18n.addResourceBundle('en', 'translation', en, true, false);
i18n.addResourceBundle('it', 'translation', it, true, false);

export type Way = 'drawing' | 'draw' | 'words' | 'photos' | 'empty';
const WAYS: { way: Way; icon: ReactNode }[] = [
  { way: 'drawing', icon: <FileImage size={22} aria-hidden /> },
  { way: 'draw', icon: <Brush size={22} aria-hidden /> },
  { way: 'words', icon: <PenLine size={22} aria-hidden /> },
  { way: 'photos', icon: <Images size={22} aria-hidden /> },
  { way: 'empty', icon: <Square size={22} aria-hidden /> },
];

type Step =
  | { at: 'choose' }
  | { at: 'file' }
  | { at: 'reading'; job?: ReconstructionOut }
  | { at: 'draw' }
  | { at: 'words' }
  | { at: 'review'; proposal: SketchProposal; modelNote?: string };

const MODEL_NOTES = new Set(['refused', 'busy', 'unreachable']);

/** Freehand strokes become straight pieces at about 1 % of the sheet. */
/** Rooms the drawing leaves unnamed get a placeholder in the user's language. */
const unnamed = (n: number) => i18n.t('start.unnamedRoom', { n });

export function proposalFromStrokes(strokes: readonly (readonly P2[])[]): SketchProposal {
  return interpretSketch({ segments: strokesToSegments(strokes, 6) }, { unnamed });
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Guided start (M8): name the home, then pick how to begin — a drawing (photo, scan, PDF), a
 * freehand sketch, words, room photos or an empty plan. Drawings are read into a proposal the
 * user checks by answering a few questions before the home is built.
 */
export default function StartPage({ api = httpStartApi }: { api?: StartApi }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const nameId = useId();
  const fileId = useId();
  const wordsId = useId();
  const [name, setName] = useState(() => t('start.defaultName'));
  const [way, setWay] = useState<Way>('drawing');
  const [step, setStep] = useState<Step>({ at: 'choose' });
  const [file, setFile] = useState<File | null>(null);
  const [useModel, setUseModel] = useState(false);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const homeId = useRef<string | null>(null);
  const feats = useQuery({ queryKey: ['features'], queryFn: () => api.features() });
  const parsed = useMemo(() => parseRoomsText(words), [words]);

  const ensureHome = async (): Promise<string> => {
    if (homeId.current) return homeId.current;
    const h = await api.createHome(name.trim() || t('start.defaultName'));
    homeId.current = h.id;
    void qc.invalidateQueries({ queryKey: homesQueryKey });
    return h.id;
  };
  const open = (id: string) => {
    void navigate(`/homes/${id}`);
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const next = (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (way === 'drawing') setStep({ at: 'file' });
    else if (way === 'draw') setStep({ at: 'draw' });
    else if (way === 'words') setStep({ at: 'words' });
    else
      void run(async () => {
        open(await ensureHome());
      });
  };

  const readDrawing = (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!file) return;
    void run(async () => {
      let picture: File;
      try {
        picture = await drawingPicture(file);
      } catch (err) {
        if (err instanceof DrawingFileError)
          throw new Error(t(`start.fileError_${err.code}`), { cause: err });
        throw err;
      }
      const id = await ensureHome();
      const photo = await api.uploadDrawing(id, picture);
      setStep({ at: 'reading' });
      const started = await api.readDrawing(
        id,
        photo.id,
        useModel && Boolean(feats.data?.planModel),
      );
      const done = await waitForJob(api, started, (j) => {
        setStep({ at: 'reading', job: j });
      });
      if (done.status !== 'succeeded') {
        setStep({ at: 'file' });
        throw new Error(t('start.readFailed'));
      }
      const reading = readPlanResult(done.result);
      const status = reading.modelStatus;
      setStep({
        at: 'review',
        proposal: interpretSketch(reading.input, { unnamed }),
        ...(useModel && status !== 'used' && status !== 'off'
          ? {
              modelNote: t(
                MODEL_NOTES.has(status) ? `start.modelStatus_${status}` : 'start.modelStatus_other',
              ),
            }
          : {}),
      });
    });
  };

  const buildFrom = (proposal: SketchProposal) => {
    void run(async () => {
      const id = await ensureHome();
      await buildHome(api.scenes, id, (floorId) => sketchCommand(proposal, { floorId }));
      open(id);
    });
  };

  const buildWords = (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!parsed.rooms.length) return;
    void run(async () => {
      const id = await ensureHome();
      await buildHome(api.scenes, id, (floorId) => roomsFromParsed(parsed.rooms, floorId));
      open(id);
    });
  };

  const back = (
    <button
      type="button"
      className="button secondary"
      disabled={busy}
      onClick={() => {
        setError(undefined);
        setStep({ at: 'choose' });
      }}
    >
      {t('start.back')}
    </button>
  );
  const errorNote = error && step.at !== 'review' && (
    <p role="alert" className="error">
      {error}
    </p>
  );

  return (
    <section className="start" aria-labelledby="start-title">
      <h1 id="start-title">{t('start.title')}</h1>

      {step.at === 'choose' && (
        <form onSubmit={next}>
          <label htmlFor={nameId}>{t('start.name')}</label>
          <input
            id={nameId}
            value={name}
            required
            maxLength={120}
            autoComplete="off"
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
          <fieldset className="ways">
            <legend>{t('start.intro')}</legend>
            {WAYS.map(({ way: w, icon }) => (
              <label key={w} className={w === way ? 'way card glass selected' : 'way card glass'}>
                <input
                  type="radio"
                  name="way"
                  value={w}
                  checked={w === way}
                  onChange={() => {
                    setWay(w);
                  }}
                />
                {icon}
                <strong>{t(`start.way_${w}`)}</strong>
                <span>{t(`start.way_${w}Body`)}</span>
              </label>
            ))}
          </fieldset>
          {way === 'photos' && <p className="hint">{t('start.photosNote')}</p>}
          {errorNote}
          <div className="dialog-actions">
            <button type="submit" className="button" disabled={busy}>
              {way === 'photos' || way === 'empty' ? t('start.create') : t('start.next')}
            </button>
          </div>
        </form>
      )}

      {step.at === 'file' && (
        <form onSubmit={readDrawing}>
          <label htmlFor={fileId}>{t('start.pickFile')}</label>
          <input
            id={fileId}
            type="file"
            accept={DRAWING_TYPES}
            aria-describedby={`${fileId}-hint`}
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
            }}
          />
          <p id={`${fileId}-hint`} className="hint">
            {t('start.fileHint')}
          </p>
          {feats.data?.planModel && (
            <div className="consent">
              <label>
                <input
                  type="checkbox"
                  checked={useModel}
                  aria-describedby={`${fileId}-model`}
                  onChange={(e) => {
                    setUseModel(e.target.checked);
                  }}
                />{' '}
                {t('start.useModel')}
              </label>
              <p id={`${fileId}-model`} className="hint warning">
                {t('start.useModelWarning')}
              </p>
            </div>
          )}
          {errorNote}
          <div className="dialog-actions">
            {back}
            <button type="submit" className="button" disabled={!file || busy} aria-busy={busy}>
              {t('start.read')}
            </button>
          </div>
        </form>
      )}

      {step.at === 'reading' && (
        <div aria-live="polite" aria-busy="true" className="reading">
          <p>{t('start.reading')}</p>
          <progress max={100} value={step.job?.progress ?? 0} />
          <p className="hint">
            {t(`start.stage_${step.job?.stage ?? 'queued'}`, { defaultValue: '' })}
          </p>
        </div>
      )}

      {step.at === 'draw' && (
        <>
          <FreehandCanvas
            onDone={(strokes) => {
              setStep({ at: 'review', proposal: proposalFromStrokes(strokes) });
            }}
          />
          <div className="dialog-actions">{back}</div>
        </>
      )}

      {step.at === 'words' && (
        <form onSubmit={buildWords}>
          <label htmlFor={wordsId}>{t('start.wordsTitle')}</label>
          <textarea
            id={wordsId}
            rows={5}
            maxLength={5000}
            value={words}
            placeholder={t('rooms.placeholder')}
            onChange={(e) => {
              setWords(e.target.value);
            }}
          />
          <p className="hint" aria-live="polite">
            {parsed.rooms.length
              ? t('start.wordsFound', { count: parsed.rooms.length })
              : t('start.wordsNone')}
          </p>
          {errorNote}
          <div className="dialog-actions">
            {back}
            <button type="submit" className="button" disabled={!parsed.rooms.length || busy}>
              {t('start.create')}
            </button>
          </div>
        </form>
      )}

      {step.at === 'review' && (
        <>
          {step.modelNote && <p className="hint warning">{step.modelNote}</p>}
          <SketchReview
            proposal={step.proposal}
            onChange={(proposal) => {
              setStep({ ...step, proposal });
            }}
            onBuild={() => {
              buildFrom(step.proposal);
            }}
            building={busy}
            {...(error ? { error } : {})}
          />
          <div className="dialog-actions">{back}</div>
        </>
      )}
    </section>
  );
}
