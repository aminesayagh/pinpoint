import { i18n } from '#i18n';

/** MAS-302: Pinpoint's language, Chrome's when it is French, English for any other. */
export const LANG = i18n.t('@@ui_locale').startsWith('fr') ? 'fr' : 'en';
