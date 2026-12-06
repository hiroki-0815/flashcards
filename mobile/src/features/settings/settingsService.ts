// The learner's settings, saved on the device (app_settings). Unknown stored values are
// ignored and read as the default, so a bad value can never break the app.
import { LEARNING_LANGUAGES, type LearningLanguage } from '@/db/schema';
import type { Db, DbOrTx } from '@/db/types';
import { hasAnyCardRows } from '@/features/cards/cardRepository';
import { hasAnyFolderRows } from '@/features/library/folderRepository';
import { resolveLanguage, type AppLanguage } from '@/lib/i18n/resolveLanguage';

import { deleteSetting, readSetting, writeSetting } from './settingsRepository';

export const APP_LANGUAGE_CHOICES = ['system', 'en', 'ja'] as const;
/** 'system' follows the phone's languages; 'en' / 'ja' pin the app's text. */
export type AppLanguageChoice = (typeof APP_LANGUAGE_CHOICES)[number];

/** Study session lengths offered in Settings, in minutes; null = until today's list is done. */
export const SESSION_MINUTES_CHOICES = [null, 3, 5, 10] as const;
export type SessionMinutes = (typeof SESSION_MINUTES_CHOICES)[number];
/** Until done: a commute cuts sessions short anyway, and progress is always kept. */
const DEFAULT_SESSION_MINUTES: SessionMinutes = null;

/** How well cards should be remembered when they come back (FSRS desired retention). */
export const MEMORY_TARGETS = { standard: 0.9, high: 0.95 } as const;
export type MemoryTarget = keyof typeof MEMORY_TARGETS;
const MEMORY_TARGET_CHOICES = Object.keys(MEMORY_TARGETS) as MemoryTarget[];

export type Settings = {
  /** null until the learner chooses (first launch asks: Task 2B.3). */
  learningLanguage: LearningLanguage | null;
  appLanguage: AppLanguageChoice;
  /** Length of a study session (until done, unless the learner picks a length). */
  sessionMinutes: SessionMinutes;
  /** 'standard' (90 %) until the learner picks 'high' (95 %). */
  memoryTarget: MemoryTarget;
};

const KEYS = {
  learningLanguage: 'learning_language',
  appLanguage: 'app_language',
  sessionMinutes: 'session_minutes',
  memoryTarget: 'memory_target',
} as const;

const NO_LIMIT = 'none';
function parseSessionMinutes(value: string | null): SessionMinutes {
  if (value === NO_LIMIT) return null;
  const minutes = SESSION_MINUTES_CHOICES.find((m) => m !== null && String(m) === value);
  return minutes ?? DEFAULT_SESSION_MINUTES;
}

const oneOf = <T extends string>(choices: readonly T[], value: string | null): T | null =>
  value !== null && (choices as readonly string[]).includes(value) ? (value as T) : null;

export function getSettings(db: Db): Settings {
  return {
    learningLanguage: oneOf(LEARNING_LANGUAGES, readSetting(db, KEYS.learningLanguage)),
    appLanguage: oneOf(APP_LANGUAGE_CHOICES, readSetting(db, KEYS.appLanguage)) ?? 'system',
    sessionMinutes: parseSessionMinutes(readSetting(db, KEYS.sessionMinutes)),
    memoryTarget: oneOf(MEMORY_TARGET_CHOICES, readSetting(db, KEYS.memoryTarget)) ?? 'standard',
  };
}

/** The FSRS desired retention for the learner's memory target. */
export function getDesiredRetention(db: DbOrTx): number {
  const target = oneOf(MEMORY_TARGET_CHOICES, readSetting(db, KEYS.memoryTarget)) ?? 'standard';
  return MEMORY_TARGETS[target];
}

/** Changes the memory target. Cards keep their current due dates; new answers use the new target. */
export function setMemoryTarget(db: Db, target: MemoryTarget) {
  writeSetting(db, KEYS.memoryTarget, target);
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

export function setSessionMinutes(db: Db, minutes: SessionMinutes) {
  writeSetting(db, KEYS.sessionMinutes, minutes === null ? NO_LIMIT : String(minutes));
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
