import i18n from 'i18next';
import en from './structures/en.json';
import it from './structures/it.json';

/**
 * Strings of the attic, beam, skylight, stair and floor panels (M6). They are only used by the
 * editor, so they ship with the editor's lazy chunk instead of the initial bundle.
 */
function register() {
  i18n.addResourceBundle('en', 'translation', en, true, false);
  i18n.addResourceBundle('it', 'translation', it, true, false);
}

if (i18n.isInitialized) register();
else i18n.on('initialized', register);
