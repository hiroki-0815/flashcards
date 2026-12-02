import { createInstance, type i18n } from 'i18next';
import { initReactI18next } from 'react-i18next';

import { en } from './locales/en';
import { ja } from './locales/ja';
import { FALLBACK_LANGUAGE, type AppLanguage } from './resolveLanguage';

export const resources = {
  en: { translation: en },
  ja: { translation: ja },
} as const;

/** A configured i18next instance (separate function so tests can create their own). */
export function createI18n(language: AppLanguage): i18n {
  const instance = createInstance();
  instance.use(initReactI18next).init({
    resources,
    lng: language,
    fallbackLng: FALLBACK_LANGUAGE,
    // Resources are bundled, so initialize synchronously: text is ready on the first render.
    initAsync: false,
    // React Native renders text safely; HTML escaping would show "&amp;" etc.
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  return instance;
}
