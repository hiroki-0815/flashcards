// The learner's settings, saved on the device (app_settings). Unknown stored values are
// ignored and read as the default, so a bad value can never break the app.
import { LEARNING_LANGUAGES, type LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { hasAnyCardRows } from '@/features/cards/cardRepository';
import { hasAnyFolderRows } from '@/features/library/folderRepository';
import { resolveLanguage, type AppLanguage } from '@/lib/i18n/resolveLanguage';

import { deleteSetting, readSetting, writeSetting } from './settingsRepository';

export const APP_LANGUAGE_CHOICES = ['system', 'en', 'ja'] as const;
/** 'system' follows the phone's languages; 'en' / 'ja' pin the app's text. */
export type AppLanguageChoice = (typeof APP_LANGUAGE_CHOICES)[number];

export type Settings = {
  /** null until the learner chooses (first launch asks: Task 2B.3). */
  learningLanguage: LearningLanguage | null;
  appLanguage: AppLanguageChoice;
};

const KEYS = { learningLanguage: 'learning_language', appLanguage: 'app_language' } as const;

const oneOf = <T extends string>(choices: readonly T[], value: string | null): T | null =>
  value !== null && (choices as readonly string[]).includes(value) ? (value as T) : null;

export function getSettings(db: Db): Settings {
  return {
    learningLanguage: oneOf(LEARNING_LANGUAGES, readSetting(db, KEYS.learningLanguage)),
    appLanguage: oneOf(APP_LANGUAGE_CHOICES, readSetting(db, KEYS.appLanguage)) ?? 'system',
  };
}

export function setLearningLanguage(db: Db, language: LearningLanguage) {
  writeSetting(db, KEYS.learningLanguage, language);
}

/**
 * Installs from before the learning-language choice existed already hold a library, and all
 * of it is Japanese (migration 0003): keep learning Japanese without asking. A fresh install
 * (no cards or folders ever) stays unchosen, so the first launch asks.
 */
export function adoptLanguageOfExistingLibrary(db: Db) {
  if (getSettings(db).learningLanguage !== null) return;
  if (hasAnyCardRows(db) || hasAnyFolderRows(db)) setLearningLanguage(db, 'ja');
}

/** Development only: forget the learning language so the welcome screen shows again. */
export function clearLearningLanguage(db: Db) {
  deleteSetting(db, KEYS.learningLanguage);
}

export function setAppLanguage(db: Db, choice: AppLanguageChoice) {
  writeSetting(db, KEYS.appLanguage, choice);
}

/** The language the app's text should use for a choice, given the phone's languages. */
export function resolveAppLanguage(
  choice: AppLanguageChoice,
  phoneLanguages: readonly (string | null | undefined)[],
): AppLanguage {
  return choice === 'system' ? resolveLanguage(phoneLanguages) : choice;
}
