import * as Dialog from '@radix-ui/react-dialog';
import { useState, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { ApiError } from '../../lib/api';
import { loginUrl, useSession } from '../auth/session';
import { AccountData } from './AccountData';
import { useCreateHome, useHomes } from './homes';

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
        <button type="button" className="button">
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
        <CreateHomeDialog />
      </div>
      {homes.isError && <ErrorNote error={homes.error} />}
      {homes.data?.length === 0 && <p>{t('homes.empty')}</p>}
      <ul className="cards">
        {homes.data?.map((h) => (
          <li key={h.id} className="card">
            <h2>
              <Link to={`/homes/${h.id}`}>{h.name}</Link>
            </h2>
            <p>{t('homes.created', { date: fmt.format(new Date(h.createdAt)) })}</p>
          </li>
        ))}
      </ul>
      <p>
        <Link to="/demo">{t('demo.link')}</Link>
      </p>
      <AccountData />
    </section>
  );
}
