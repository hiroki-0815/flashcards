import { getLocales } from 'expo-localization';

import { db } from '@/db/client';
import { i18n } from '@/lib/i18n';

import {
  adoptLanguageOfExistingLibrary,
  getSettings,
  resolveAppLanguage,
  type AppLanguageChoice,
} from './settingsService';

const phoneLanguages = () => getLocales().map((locale) => locale.languageCode);

/** Switches the app's text to the language for this choice. */
export async function applyAppLanguage(choice: AppLanguageChoice) {
  await i18n.changeLanguage(resolveAppLanguage(choice, phoneLanguages()));
}

/** At startup, after the database is ready: use the saved choice before the first screen shows. */
export async function applyStoredAppLanguage() {
  await applyAppLanguage(getSettings(db).appLanguage);
}

/** Everything settings need at startup, before the first screen. */
export async function prepareSettings() {
  adoptLanguageOfExistingLibrary(db);
  await applyStoredAppLanguage();
}
