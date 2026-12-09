import type { PhotoOut } from '@hometwin/api-client';
import { assetName, type CatalogAsset } from '@hometwin/catalog';
import {
  addRoomWithFurniture,
  nextRoomOrigin,
  parseRoomHint,
  rankAssets,
  type AcceptedPiece,
  type DetectedPiece,
} from '@hometwin/editor-core';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../../lib/api';
import { useCatalogIndex, useEditorStore } from './context';
import { NumberField } from './fields';
import {
  httpReconstructionApi,
  parseProposals,
  type ReconstructionApi,
  type RoomProposal,
} from './reconstruction';

const SLOTS = 4;
/** Pieces at or above this confidence start ticked; the user decides for every piece. */
export const PRESELECT_CONFIDENCE = 0.5;

function PhotoSlot({
  index,
  photo,
  onFile,
  busy,
}: {
  index: number;
  photo: PhotoOut | undefined;
  onFile: (f: File) => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <li className="photo-slot">
      <label htmlFor={id}>{t('photos.slot', { n: index + 1 })}</label>
      {photo ? (
        <img src={photo.url} alt={t('photos.slot', { n: index + 1 })} width={72} height={96} />
      ) : (
        <span className="thumb-placeholder" aria-hidden="true" />
      )}
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
        }}
      />
      {photo &&
        (photo.quality['issues'] as string[] | undefined)?.map((issue) => (
          <span key={issue} className="badge warning">
            {t(`photos.issue.${issue}`)}
          </span>
        ))}
    </li>
  );
}

type Dims = { width: number; depth: number; height: number };

interface PieceChoice {
  include: boolean;
  assetId: string | undefined;
}

/** Models of the detected category first (closest size first), then every other category, so
 *  the user can also fix a wrong category. */
function modelOptions(assets: readonly CatalogAsset[], piece: DetectedPiece) {
  const ranked = rankAssets(assets, piece);
  const others = new Map<string, CatalogAsset[]>();
  for (const a of assets) {
    if (a.category === piece.category || a.placement !== 'floor') continue;
    others.set(a.category, [...(others.get(a.category) ?? []), a]);
  }
  return { ranked, others: [...others.entries()].sort(([a], [b]) => a.localeCompare(b)) };
}

function FurnitureRow({
  piece,
  photoNumber,
  assets,
  choice,
  onChange,
}: {
  piece: DetectedPiece;
  photoNumber: number;
  assets: readonly CatalogAsset[];
  choice: PieceChoice;
  onChange: (c: PieceChoice) => void;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const category = t(`categories.${piece.category}`, { defaultValue: piece.category });
  const { ranked, others } = modelOptions(assets, piece);
  return (
    <li className="furniture-row">
      <input
        id={id}
        type="checkbox"
        checked={choice.include && choice.assetId !== undefined}
        disabled={choice.assetId === undefined}
        onChange={(e) => {
          onChange({ ...choice, include: e.target.checked });
        }}
      />
      <label htmlFor={id}>{category}</label>
      <select
        aria-label={t('photos.furnitureModel', { category })}
        value={choice.assetId ?? ''}
        onChange={(e) => {
          onChange({ include: e.target.value !== '', assetId: e.target.value || undefined });
        }}
      >
        {ranked.length === 0 && <option value="">{t('photos.furnitureNoModel')}</option>}
        {ranked.map((a) => (
          <option key={a.id} value={a.id}>
            {assetName(a, i18n.language)}
          </option>
        ))}
        {others.map(([cat, list]) => (
          <optgroup key={cat} label={t(`categories.${cat}`, { defaultValue: cat })}>
            {list.map((a) => (
              <option key={a.id} value={a.id}>
                {assetName(a, i18n.language)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <small>
        {t('photos.confidence', { value: Math.round(piece.confidence * 100) })} ·{' '}
        {t('photos.slot', { n: photoNumber })}
      </small>
    </li>
  );
}

function ProposalCard({
  proposal,
  assets,
  onAdd,
}: {
  proposal: RoomProposal;
  assets: readonly CatalogAsset[];
  onAdd: (dims: Dims, pieces: AcceptedPiece[]) => void;
}) {
  const { t } = useTranslation();
  const [dims, setDims] = useState({
    width: proposal.width.value,
    depth: proposal.depth.value,
    height: proposal.height.value,
  });
  const [choices, setChoices] = useState<PieceChoice[]>(() =>
    proposal.furniture.map((p) => {
      const best = rankAssets(assets, p)[0]?.id;
      return { include: best !== undefined && p.confidence >= PRESELECT_CONFIDENCE, assetId: best };
    }),
  );
  const byId = new Map(assets.map((a) => [a.id, a]));
  const photoNumber = (photoId: string) =>
    proposal.photos.findIndex((ph) => ph.photoId === photoId) + 1;
  const accepted = (): AcceptedPiece[] =>
    proposal.furniture.flatMap((piece, i) => {
      const c = choices[i];
      const asset = c?.assetId === undefined ? undefined : byId.get(c.assetId);
      return c?.include && asset ? [{ piece, asset }] : [];
    });
  const row = (key: 'width' | 'depth' | 'height') => (
    <div className="proposal-row">
      <NumberField
        label={t(`rooms.${key}`)}
        value={dims[key]}
        min={key === 'height' ? 1.8 : 0.5}
        max={50}
        onCommit={(v) => {
          setDims((d) => ({ ...d, [key]: v }));
        }}
      />
      <small>
        {t(`photos.source.${proposal[key].source}`)} ·{' '}
        {t('photos.confidence', { value: Math.round(proposal[key].confidence * 100) })}
      </small>
    </div>
  );
  return (
    <section className="proposal" aria-label={t('photos.proposalFor', { name: proposal.name })}>
      <h3>{t('photos.proposalFor', { name: proposal.name })}</h3>
      {row('width')}
      {row('depth')}
      {row('height')}
      {proposal.warnings.map((w, i) => (
        <p key={i} className="warning">
          {w}
        </p>
      ))}
      {proposal.furniture.length > 0 && (
        <fieldset className="furniture-found">
          <legend>{t('photos.furnitureFound', { count: proposal.furniture.length })}</legend>
          <ul>
            {proposal.furniture.map((piece, i) => (
              <FurnitureRow
                key={i}
                piece={piece}
                photoNumber={photoNumber(piece.photoId)}
                assets={assets}
                choice={choices[i] ?? { include: false, assetId: undefined }}
                onChange={(c) => {
                  setChoices((cs) => cs.map((old, j) => (j === i ? c : old)));
                }}
              />
            ))}
          </ul>
        </fieldset>
      )}
      {proposal.photos
        .filter((p) => !p.ok)
        .map((p, i) => (
          <p key={`${p.photoId}-${i}`} className="hint">
            {t('photos.photoFailed', { n: i + 1 })}: {p.error}
          </p>
        ))}
      <button
        type="button"
        className="button"
        onClick={() => {
          onAdd(dims, accepted());
        }}
      >
        {t('photos.addToPlan')}
      </button>
    </section>
  );
}

/**
 * Photo + text → room proposal (M2). The AI proposes, the user checks and corrects the numbers,
 * then adds the room to the plan as an ordinary undoable command.
 */
/** Accepted pieces named in the app's language, as pieces added from the catalogue are (M10). */
export function localisedPieces(pieces: AcceptedPiece[], language: string): AcceptedPiece[] {
  return pieces.map((x) => ({ ...x, asset: { ...x.asset, name: assetName(x.asset, language) } }));
}

export function PhotosPanel({
  homeId,
  api = httpReconstructionApi,
}: {
  homeId: string;
  api?: ReconstructionApi;
}) {
  const { t, i18n } = useTranslation();
  const store = useEditorStore();
  const catalog = useCatalogIndex();
  const textId = useId();
  const detectId = useId();
  const [detect, setDetect] = useState(true);
  const [ref] = useState(() => `room-${Date.now().toString(36)}`);
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<(PhotoOut | undefined)[]>(Array.from({ length: SLOTS }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [jobId, setJobId] = useState<string | undefined>();
  const [added, setAdded] = useState(false);

  const job = useQuery({
    queryKey: ['reconstruction', jobId],
    queryFn: () => api.get(jobId ?? ''),
    enabled: jobId !== undefined,
    refetchInterval: (q) =>
      q.state.data && ['succeeded', 'failed'].includes(q.state.data.status) ? false : 1000,
  });

  const parsed = description.trim() ? parseRoomHint(description) : undefined;

  const upload = async (index: number, file: File) => {
    setBusy(true);
    setError(undefined);
    try {
      const photo = await api.uploadPhoto(homeId, file, ref);
      setPhotos((ps) => ps.map((p, i) => (i === index ? photo : p)));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('photos.uploadFailed'));
    } finally {
      setBusy(false);
    }
  };

  const estimate = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const started = await api.start(homeId, [
        {
          ref,
          name: parsed?.name ?? t('roomTypes.other'),
          type: parsed?.type ?? 'other',
          ...(parsed?.width ? { width: parsed.width } : {}),
          ...(parsed?.depth ? { depth: parsed.depth } : {}),
          ...(parsed?.height ? { height: parsed.height } : {}),
          photoIds: photos.filter((p): p is PhotoOut => p !== undefined).map((p) => p.id),
          detectFurniture: detect,
        },
      ]);
      setJobId(started.id);
      setAdded(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('photos.startFailed'));
    } finally {
      setBusy(false);
    }
  };

  let proposals: RoomProposal[] = [];
  let resultError: string | undefined;
  if (job.data?.status === 'succeeded') {
    try {
      proposals = parseProposals(job.data.result);
    } catch {
      resultError = t('photos.badResult');
    }
  }

  const addToPlan = (p: RoomProposal, dims: Dims, pieces: AcceptedPiece[]) => {
    const s = store.getState();
    if (
      s.dispatch(
        addRoomWithFurniture({
          floorId: s.floorId,
          name: p.name,
          type: p.type,
          origin: nextRoomOrigin(s.history.present, s.floorId),
          ...dims,
          proposed: { width: p.width.value, depth: p.depth.value },
          confidence: Math.min(p.width.confidence, p.depth.confidence, p.height.confidence),
          pieces: localisedPieces(pieces, i18n.language),
        }),
      )
    ) {
      setAdded(true);
    }
  };

  const uploaded = photos.filter(Boolean).length;
  return (
    <section className="panel" aria-labelledby="photos-title">
      <h2 id="photos-title">{t('photos.title')}</h2>
      <p className="hint">{t('photos.guide')}</p>
      <label htmlFor={textId}>{t('photos.description')}</label>
      <input
        id={textId}
        value={description}
        maxLength={300}
        placeholder={t('photos.descriptionPlaceholder')}
        onChange={(e) => {
          setDescription(e.target.value);
        }}
      />
      <ol className="photo-slots">
        {photos.map((p, i) => (
          <PhotoSlot key={i} index={i} photo={p} busy={busy} onFile={(f) => void upload(i, f)} />
        ))}
      </ol>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="check-row">
        <input
          id={detectId}
          type="checkbox"
          checked={detect}
          onChange={(e) => {
            setDetect(e.target.checked);
          }}
        />
        <label htmlFor={detectId}>{t('photos.detectFurniture')}</label>
      </div>
      <button
        type="button"
        className="button"
        disabled={busy || uploaded === 0}
        onClick={() => void estimate()}
      >
        {t('photos.estimate')}
      </button>
      {job.data && job.data.status !== 'succeeded' && job.data.status !== 'failed' && (
        <div role="status" aria-live="polite">
          <progress max={100} value={job.data.progress} aria-label={t('photos.progress')} />{' '}
          {t(`photos.stage.${job.data.stage}`, { defaultValue: job.data.stage })}
        </div>
      )}
      {job.data?.status === 'failed' && (
        <p role="alert" className="error">
          {t('photos.jobFailed')}
        </p>
      )}
      {resultError && (
        <p role="alert" className="error">
          {resultError}
        </p>
      )}
      {added && <p role="status">{t('photos.added')}</p>}
      {!added &&
        proposals.map((p) => (
          <ProposalCard
            key={`${p.ref}-${catalog.size}`} // re-rank once the catalogue has loaded
            proposal={p}
            assets={[...catalog.values()]}
            onAdd={(dims, pieces) => {
              addToPlan(p, dims, pieces);
            }}
          />
        ))}
    </section>
  );
}
