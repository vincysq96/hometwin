import { useQueryClient } from '@tanstack/react-query';
import { Command as CommandIcon, House, Monitor, Moon, Sun } from 'lucide-react';
import { lazy, Suspense, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { SUPPORTED_LANGUAGES } from '../i18n';
import { logout, useSession } from '../features/auth/session';
import {
  CommandsProvider,
  useCommandRegistry,
  useCommandShortcut,
  type Command,
} from '../features/design/commands';
import { useTheme, type ThemeChoice } from '../features/design/theme';

const CommandPalette = lazy(() => import('../features/design/CommandPalette'));

const THEMES: ThemeChoice[] = ['system', 'studio', 'glass'];
const THEME_ICON = { system: Monitor, studio: Sun, glass: Moon } as const;

/** Light / dark / system switch (M7, ADR 0019). */
export function ThemeSwitch() {
  const { t } = useTranslation();
  const { choice, setChoice } = useTheme();
  return (
    <div className="segmented icons" role="radiogroup" aria-label={t('shell.theme')}>
      {THEMES.map((c) => {
        const Icon = THEME_ICON[c];
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={choice === c}
            aria-label={t(`shell.theme_${c}`)}
            title={t(`shell.theme_${c}`)}
            onClick={() => {
              setChoice(c);
            }}
          >
            <Icon size={15} aria-hidden />
          </button>
        );
      })}
    </div>
  );
}

function Shell({ navigate: leave }: { navigate: (url: string) => void }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const go = useNavigate();
  const { setChoice } = useTheme();
  const registry = useCommandRegistry();
  const user = session.data?.user;
  const openPalette = useCallback(() => {
    registry.setOpen(true);
  }, [registry]);
  useCommandShortcut(openPalette);

  const signOut = useCallback(() => {
    void logout(leave).then(() => {
      qc.clear();
    });
  }, [leave, qc]);

  const commands = useMemo<Command[]>(() => {
    const shell: Command[] = [
      {
        id: 'go-homes',
        group: t('shell.group_go'),
        label: t('shell.cmd_go', { name: t('shell.navHomes') }),
        run: () => void go('/'),
      },
      {
        id: 'go-demo',
        group: t('shell.group_go'),
        label: t('shell.cmd_go', { name: t('shell.navDemo') }),
        run: () => void go('/demo'),
      },
      ...THEMES.map((c) => ({
        id: `theme-${c}`,
        group: t('shell.group_view'),
        label: t('shell.cmd_theme', { name: t(`shell.theme_${c}`) }),
        run: () => {
          setChoice(c);
        },
      })),
      ...SUPPORTED_LANGUAGES.map((l) => ({
        id: `lang-${l}`,
        group: t('shell.group_view'),
        label: t('shell.cmd_language', { name: l.toUpperCase() }),
        run: () => void i18n.changeLanguage(l),
      })),
      ...(user
        ? [
            {
              id: 'sign-out',
              group: t('shell.group_account'),
              label: t('auth.signOut'),
              run: signOut,
            },
          ]
        : []),
    ];
    return [...[...registry.sources.values()].flat(), ...shell];
  }, [t, i18n, go, setChoice, user, signOut, registry.sources]);

  return (
    <>
      <a className="skip-link" href="#main">
        {t('app.skipToContent')}
      </a>
      <header className="topbar">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden>
            <House size={16} />
          </span>
          {t('app.name')}
        </Link>
        <nav className="topbar-nav" aria-label={t('shell.nav')}>
          <NavLink to="/" end>
            {t('shell.navHomes')}
          </NavLink>
          <NavLink to="/demo">{t('shell.navDemo')}</NavLink>
        </nav>
        <div className="topbar-actions">
          <button type="button" className="command-button" onClick={openPalette}>
            <CommandIcon size={15} aria-hidden />
            <span className="command-label">{t('shell.commands')}</span>
            <kbd>Ctrl K</kbd>
          </button>
          <ThemeSwitch />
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
              <button type="button" className="button secondary" onClick={signOut}>
                {t('auth.signOut')}
              </button>
            </>
          )}
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
      {registry.open && (
        <Suspense fallback={null}>
          <CommandPalette open onOpenChange={registry.setOpen} commands={commands} />
        </Suspense>
      )}
    </>
  );
}

/** App shell (M7): floating top bar, theme switch, language, account and the command palette. */
export function Layout({
  navigate = (url: string) => {
    window.location.assign(url);
  },
}: {
  navigate?: (url: string) => void;
}) {
  return (
    <CommandsProvider>
      <Shell navigate={navigate} />
    </CommandsProvider>
  );
}
