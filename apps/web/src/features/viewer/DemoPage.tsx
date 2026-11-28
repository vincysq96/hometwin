import { validateScene } from '@hometwin/scene-schema';
import sample from '@hometwin/scene-schema/fixtures/valid/three-rooms.json';
import { lazy, Suspense, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

const HomeViewer = lazy(() => import('./HomeViewer'));

/** Public page rendering the shared sample scene: validates it in the browser, then shows it in 3D. */
export function DemoPage() {
  const { t } = useTranslation();
  const result = useMemo(() => validateScene(sample), []);

  return (
    <section>
      <h1>{t('demo.title')}</h1>
      {result.ok ? (
        <Suspense fallback={<p aria-busy="true">{t('demo.loading')}</p>}>
          <HomeViewer geometry={result.value.geometry} label={t('demo.viewerLabel')} />
        </Suspense>
      ) : (
        <p role="alert" className="error">
          {t('demo.invalid')}
        </p>
      )}
    </section>
  );
}
