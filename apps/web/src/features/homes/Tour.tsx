import { useState } from 'react';
import i18n from 'i18next';
import { useTranslation } from 'react-i18next';
import en from '../../i18n/tour/en.json';
import it from '../../i18n/tour/it.json';

// Tour strings ship with this lazy chunk, not the initial bundle.
i18n.addResourceBundle('en', 'translation', en, true, false);
i18n.addResourceBundle('it', 'translation', it, true, false);

import { TOUR_KEY as KEY, tourDone } from './tour-state';

const STEPS = 3;

/**
 * First-run tour (M7): three short cards in a corner, skippable, shown once. It is a labelled
 * region, not a modal: the page stays usable while it is open.
 */
export default function Tour() {
  const { t } = useTranslation();
  const [step, setStep] = useState(1);
  const [open, setOpen] = useState(() => !tourDone());
  if (!open) return null;
  const finish = () => {
    localStorage.setItem(KEY, 'done');
    setOpen(false);
  };
  const last = step === STEPS;
  return (
    <section className="tour glass" aria-labelledby="tour-title" aria-describedby="tour-body">
      <p className="eyebrow">
        {t('tour.tourLabel')} · {t('tour.tourStep', { n: step, total: STEPS })}
      </p>
      <h2 id="tour-title">{t(`tour.tourTitle_${String(step)}`)}</h2>
      <p id="tour-body">{t(`tour.tourBody_${String(step)}`)}</p>
      <div className="tour-foot">
        <div className="tour-dots" aria-hidden>
          {Array.from({ length: STEPS }, (_, i) => (
            <span key={i} data-active={i + 1 === step} />
          ))}
        </div>
        <div className="button-row">
          {!last && (
            <button type="button" className="button secondary" onClick={finish}>
              {t('tour.tourSkip')}
            </button>
          )}
          <button
            type="button"
            className="button"
            onClick={() => {
              if (last) finish();
              else setStep(step + 1);
            }}
          >
            {t(last ? 'tour.tourDone' : 'tour.tourNext')}
          </button>
        </div>
      </div>
    </section>
  );
}
