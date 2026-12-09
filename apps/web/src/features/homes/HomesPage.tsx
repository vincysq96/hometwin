import * as Dialog from '@radix-ui/react-dialog';
import { Plus, Sparkles } from 'lucide-react';
import { lazy, Suspense, useState, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { ApiError } from '../../lib/api';
import { loginUrl, useSession } from '../auth/session';
import { AccountData } from './AccountData';
import { useCreateHome, useHomes } from './homes';
import { tourDone } from './tour-state';

const Tour = lazy(() => import('./Tour'));

// The thumbnail needs the scene validator: it loads with its own chunk, after the list.
const HomeThumb = lazy(() => import('./HomeThumb'));

function ErrorNote({ error }: { error: unknown }) {
  const { t } = useTranslation();
  const id = error instanceof ApiError ? error.correlationId : undefined;
  return (
    <p role="alert" className="error">
      {t('homes.loadError')} {id && <small>{t('errors.reference', { id })}</small>}
    </p>
  );
}

function CreateHomeDialog() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const create = useCreateHome();

  const submit = (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    create.mutate(name, {
      onSuccess: () => {
        setName('');
        setOpen(false);
      },
    });
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button type="button" className="button secondary">
          <Plus size={16} aria-hidden />
          {t('homes.create')}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog" aria-describedby={undefined}>
          <Dialog.Title>{t('homes.createTitle')}</Dialog.Title>
          <form onSubmit={submit}>
            <label htmlFor="home-name">{t('homes.name')}</label>
            <input
              id="home-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
              required
              maxLength={120}
              autoComplete="off"
            />
            {create.isError && <ErrorNote error={create.error} />}
            <div className="dialog-actions">
              <Dialog.Close asChild>
                <button type="button" className="button secondary">
                  {t('homes.cancel')}
                </button>
              </Dialog.Close>
              <button type="submit" className="button" disabled={create.isPending}>
                {t('homes.save')}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Landing() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  return (
    <section className="landing">
      <p className="eyebrow">{t('shell.eyebrow')}</p>
      <h1>{t('auth.landingTitle')}</h1>
      <p>{t('auth.landingBody')}</p>
      {params.get('authError') && (
        <p role="alert" className="error">
          {t('auth.error')}
        </p>
      )}
      <p className="actions">
        <a className="button" href={loginUrl('/')}>
          {t('auth.signIn')}
        </a>
        <Link to="/demo">{t('demo.link')}</Link>
      </p>
    </section>
  );
}

export function HomesPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const signedIn = Boolean(session.data);
  const homes = useHomes(signedIn);

  if (session.isPending) return <p aria-busy="true">…</p>;
  if (session.isError) return <ErrorNote error={session.error} />;
  if (!signedIn) return <Landing />;

  const fmt = new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: 'medium' });
  return (
    <section>
      <div className="section-head">
        <h1>{t('homes.title')}</h1>
        <div className="actions">
          <Link to="/start" className="button">
            <Sparkles size={16} aria-hidden />
            {t('homes.guided')}
          </Link>
          <CreateHomeDialog />
        </div>
      </div>
      {homes.isError && <ErrorNote error={homes.error} />}
      {homes.data?.length === 0 && (
        <div className="empty-state">
          <strong>{t('homes.empty')}</strong>
          <span>{t('homes.guidedBody')}</span>
          <Link to="/start" className="button">
            <Sparkles size={16} aria-hidden />
            {t('homes.guided')}
          </Link>
        </div>
      )}
      <ul className="cards">
        {homes.data?.map((h, i) => (
          <li key={h.id} className={`card home-card delay-${String(Math.min(i, 8))}`}>
            <Suspense fallback={<span className="thumb" aria-hidden />}>
              <HomeThumb homeId={h.id} />
            </Suspense>
            <div className="home-card-body">
              <h2>
                <Link to={`/homes/${h.id}`}>{h.name}</Link>
              </h2>
              <p>{t('homes.created', { date: fmt.format(new Date(h.createdAt)) })}</p>
            </div>
          </li>
        ))}
      </ul>
      <p>
        <Link to="/demo">{t('demo.link')}</Link>
      </p>
      <AccountData />
      {!tourDone() && (
        <Suspense fallback={null}>
          <Tour />
        </Suspense>
      )}
    </section>
  );
}
