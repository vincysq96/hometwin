import { StrictMode } from 'react';
import '@fontsource-variable/inter';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { initI18n } from './i18n';
import { configureApiClient } from './lib/api';
import { applyStoredTheme } from './features/design/theme';
import { installCspNonce } from './lib/csp';
import './styles.css';

installCspNonce();
applyStoredTheme(); // before the first paint: no flash of the wrong theme
initI18n();
configureApiClient();

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
