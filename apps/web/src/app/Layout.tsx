import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, Outlet } from 'react-router';
import { SUPPORTED_LANGUAGES } from '../i18n';
import { logout, useSession } from '../features/auth/session';

export function Layout({
  navigate = (url: string) => {
    window.location.assign(url);
  },
}: {
  navigate?: (url: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const user = session.data?.user;

  return (
    <>
      <a className="skip-link" href="#main">
        {t('app.skipToContent')}
      </a>
      <header className="topbar">
        <Link to="/" className="brand">
          {t('app.name')}
        </Link>
        <div className="topbar-actions">
          <label className="lang">
            <span className="visually-hidden">{t('app.language')}</span>
            <select
              value={i18n.resolvedLanguage ?? 'en'}
              onChange={(e) => {
                void i18n.changeLanguage(e.target.value);
              }}
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {l.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          {user && (
            <>
              <span className="who">{t('auth.signedInAs', { name: user.displayName ?? '' })}</span>
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  void logout(navigate).then(() => {
                    qc.clear();
                  });
                }}
              >
                {t('auth.signOut')}
              </button>
            </>
          )}
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
    </>
  );
}
