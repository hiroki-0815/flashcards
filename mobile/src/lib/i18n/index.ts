// App-wide i18n: import once in the root layout. Screens use `useTranslation()` from react-i18next.
import { getLocales } from 'expo-localization';

import { createI18n } from './createI18n';
import { resolveLanguage } from './resolveLanguage';

export const i18n = createI18n(resolveLanguage(getLocales().map((locale) => locale.languageCode)));
