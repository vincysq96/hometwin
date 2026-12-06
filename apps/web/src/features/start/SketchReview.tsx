import {
  answerSketch,
  sketchRoomArea,
  type P2,
  type SketchAnswer,
  type SketchProposal,
  type SketchQuestion,
} from '@hometwin/editor-core';
import { useId, useState, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';

export const questionKey = (q: SketchQuestion): string =>
  `${q.kind}:${'wallId' in q ? q.wallId : 'openingId' in q ? q.openingId : q.roomId}`;

/** Questions still to show: the proposal's own, minus the ones the user skipped. */
export function pendingQuestions(
  p: SketchProposal,
  skipped: ReadonlySet<string>,
): SketchQuestion[] {
  return p.questions.filter((q) => !skipped.has(questionKey(q)));
}

const len = (a: P2, b: P2) => Math.hypot(b.x - a.x, b.z - a.z);
const pts = (o: readonly P2[]) => o.map((p) => `${String(p.x)},${String(p.z)}`).join(' ');

function PlanPreview({ p, focus }: { p: SketchProposal; focus?: SketchQuestion }) {
  const { t } = useTranslation();
  const all = [...p.rooms.flatMap((r) => r.outline), ...p.walls.flatMap((w) => [w.a, w.b])];
  if (!all.length) return null;
  const xs = all.map((q) => q.x);
  const zs = all.map((q) => q.z);
  const minX = Math.min(...xs);
  const minZ = Math.min(...zs);
  const w = Math.max(...xs) - minX || 1;
  const h = Math.max(...zs) - minZ || 1;
  const pad = Math.max(w, h) * 0.08;
  const stroke = Math.max(w, h) / 160;
  const hiRoom = focus && 'roomId' in focus ? focus.roomId : undefined;
  const hiWall = focus?.kind === 'scale' ? focus.wallId : undefined;
  const hiOpening = focus?.kind === 'opening' ? focus.openingId : undefined;
  return (
    <svg
      className="sketch-preview"
      role="img"
      aria-label={t('start.planLabel')}
      viewBox={`${String(minX - pad)} ${String(minZ - pad)} ${String(w + 2 * pad)} ${String(h + 2 * pad)}`}
    >
      {p.rooms.map((r) => (
        <polygon
          key={r.id}
          points={pts(r.outline)}
          className={r.id === hiRoom ? 'room focus' : r.source === 'model' ? 'room model' : 'room'}
        />
      ))}
      {p.walls.map((wl) => (
        <line
          key={wl.id}
          x1={wl.a.x}
          y1={wl.a.z}
          x2={wl.b.x}
          y2={wl.b.z}
          strokeWidth={stroke * (wl.exterior ? 3 : 1.5) * (wl.id === hiWall ? 1.8 : 1)}
          className={wl.id === hiWall ? 'wall focus' : 'wall'}
        />
      ))}
      {p.openings.map((o) => (
        <circle
          key={o.id}
          cx={o.pos.x}
          cy={o.pos.z}
          r={stroke * (o.id === hiOpening ? 5 : 3)}
          className={
            o.id === hiOpening ? 'opening focus' : o.confirmed ? 'opening' : 'opening open'
          }
        />
      ))}
      {p.rooms.map((r) => {
        const c = r.outline.reduce((s, q) => ({ x: s.x + q.x, z: s.z + q.z }), { x: 0, z: 0 });
        const n = r.outline.length;
        return (
          <text
            key={r.id}
            x={c.x / n}
            y={c.z / n}
            fontSize={stroke * 9}
            textAnchor="middle"
            dominantBaseline="middle"
          >
            {r.name}
          </text>
        );
      })}
    </svg>
  );
}

function QuestionCard({
  p,
  q,
  onAnswer,
  onSkip,
}: {
  p: SketchProposal;
  q: SketchQuestion;
  onAnswer: (a: SketchAnswer) => void;
  onSkip: () => void;
}) {
  const { t, i18n } = useTranslation();
  const inputId = useId();
  const wall = q.kind === 'scale' ? p.walls.find((w) => w.id === q.wallId) : undefined;
  const estimate = wall ? len(wall.a, wall.b) * p.scale.metresPerUnit : 0;
  const [value, setValue] = useState(() =>
    q.kind === 'scale'
      ? estimate.toLocaleString(i18n.resolvedLanguage, { maximumFractionDigits: 2 })
      : '',
  );
  const submit = (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (q.kind === 'scale') {
      const metres = Number(value.replace(',', '.'));
      if (Number.isFinite(metres) && metres >= 0.3 && metres <= 60) {
        onAnswer({ kind: 'scale', wallId: q.wallId, metres });
      }
    } else if (q.kind === 'room-name' && value.trim()) {
      onAnswer({ kind: 'room-name', roomId: q.roomId, name: value.trim().slice(0, 120) });
    }
  };
  const skip = (
    <button type="button" className="button secondary" onClick={onSkip}>
      {t('start.skip')}
    </button>
  );
  if (q.kind === 'opening') {
    return (
      <fieldset className="question">
        <legend>{t('start.q_opening')}</legend>
        <div className="choices">
          {(['door', 'passage', 'window', 'none'] as const).map((v) => (
            <button
              key={v}
              type="button"
              className="button secondary"
              onClick={() => {
                onAnswer({ kind: 'opening', openingId: q.openingId, value: v });
              }}
            >
              {t(`start.${v}`)}
            </button>
          ))}
          {skip}
        </div>
      </fieldset>
    );
  }
  if (q.kind === 'room-check') {
    return (
      <fieldset className="question">
        <legend>{t('start.q_roomCheck')}</legend>
        <div className="choices">
          <button
            type="button"
            className="button"
            onClick={() => {
              onAnswer({ kind: 'room-check', roomId: q.roomId, keep: true });
            }}
          >
            {t('start.yes')}
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              onAnswer({ kind: 'room-check', roomId: q.roomId, keep: false });
            }}
          >
            {t('start.no')}
          </button>
        </div>
      </fieldset>
    );
  }
  return (
    <form className="question" onSubmit={submit}>
      <label htmlFor={inputId}>
        {t(q.kind === 'scale' ? 'start.q_scale' : 'start.q_roomName')}
      </label>
      {q.kind === 'scale' && (
        <p className="hint">
          {t('start.q_scaleHint', {
            value: estimate.toLocaleString(i18n.resolvedLanguage, { maximumFractionDigits: 2 }),
          })}
        </p>
      )}
      <div className="choices">
        <input
          id={inputId}
          // Typed with a comma or a dot, so text with a numeric keyboard.
          inputMode={q.kind === 'scale' ? 'decimal' : 'text'}
          value={value}
          maxLength={q.kind === 'scale' ? 8 : 120}
          placeholder={q.kind === 'room-name' ? t('start.roomNamePlaceholder') : undefined}
          autoComplete="off"
          onChange={(e) => {
            setValue(e.target.value);
          }}
        />
        <button type="submit" className="button">
          {t('start.answer')}
        </button>
        {skip}
      </div>
    </form>
  );
}

/** Shows what the drawing became and asks the open questions, one at a time. */
export function SketchReview({
  proposal,
  onChange,
  onBuild,
  building,
  error,
}: {
  proposal: SketchProposal;
  onChange: (p: SketchProposal) => void;
  onBuild: () => void;
  building: boolean;
  error?: string;
}) {
  const { t, i18n } = useTranslation();
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const pending = pendingQuestions(proposal, skipped);
  // Answers remove questions and never add any, so the first count is the total.
  const [total] = useState(proposal.questions.length);
  const current = pending[0];
  const unconfirmed = proposal.openings.filter((o) => !o.confirmed).length;
  const area = proposal.rooms.reduce((s, r) => s + sketchRoomArea(proposal, r), 0);
  const skip = (q: SketchQuestion) => {
    setSkipped((s) => new Set([...s, questionKey(q)]));
  };
  return (
    <section className="sketch-review" aria-labelledby="review-title">
      <h2 id="review-title">{t('start.reviewTitle')}</h2>
      {proposal.rooms.length === 0 ? (
        <p role="alert" className="error">
          {t('start.noRooms')}
        </p>
      ) : (
        <p aria-live="polite">
          {t('start.reviewSummary', {
            count: proposal.rooms.length,
            area: area.toLocaleString(i18n.resolvedLanguage, { maximumFractionDigits: 0 }),
          })}
          {proposal.scale.source === 'assumed' && <> {t('start.assumedScale')}</>}
        </p>
      )}
      {proposal.warnings
        .filter((w) => w !== 'no-rooms')
        .map((w) => (
          <p key={w} className="hint warning">
            {t(`start.warning_${w}`)}
          </p>
        ))}
      <div className="sketch-review-body">
        <PlanPreview p={proposal} focus={current} />
        <div className="sketch-questions">
          {current ? (
            <>
              <p className="eyebrow">
                {t('start.question', { n: Math.max(1, total - pending.length + 1), total })}
              </p>
              <QuestionCard
                key={questionKey(current)}
                p={proposal}
                q={current}
                onAnswer={(a) => {
                  onChange(answerSketch(proposal, a));
                }}
                onSkip={() => {
                  skip(current);
                }}
              />
              <button
                type="button"
                className="link-button"
                onClick={() => {
                  setSkipped(new Set(proposal.questions.map(questionKey)));
                }}
              >
                {t('start.skipAll')}
              </button>
            </>
          ) : (
            proposal.rooms.length > 0 && <p>{t('start.allAnswered')}</p>
          )}
          {unconfirmed > 0 && !current && (
            <p className="hint">{t('start.unconfirmedOpenings', { count: unconfirmed })}</p>
          )}
          {error && (
            <p role="alert" className="error">
              {t('start.buildFailed', { reason: error })}
            </p>
          )}
          <button
            type="button"
            className="button"
            disabled={building || proposal.rooms.length === 0}
            aria-busy={building}
            onClick={onBuild}
          >
            {building ? t('start.building') : t('start.create')}
          </button>
        </div>
      </div>
    </section>
  );
}
