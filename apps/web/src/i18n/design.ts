import i18n from 'i18next';
import en from './design/en.json';
import it from './design/it.json';

/** Strings of the M7 design preview and the new UI shell; shipped with the lazy chunk using them. */
function register() {
  i18n.addResourceBundle('en', 'translation', en, true, false);
  i18n.addResourceBundle('it', 'translation', it, true, false);
}

if (i18n.isInitialized) register();
else i18n.on('initialized', register);
