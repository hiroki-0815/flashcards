import { useCallback } from 'react';

import { db } from '@/db/client';
import type { LearningLanguage } from '@/db/schema';
import { useLiveRead } from '@/db/useLiveRead';

import { showToast } from '@/lib/toast';

import { applyAppLanguage } from './startup';
import {
  clearLearningLanguage,
  getSettings,
  setAppLanguage,
  setLearningLanguage,
  setMemoryTarget,
  setSessionMinutes,
  type AppLanguageChoice,
  type MemoryTarget,
  type SessionMinutes,
} from './settingsService';

/** The saved settings (live) and the actions that change them. */
// Development only: loaded inside __DEV__ so release bundles leave the sample words and the
// "delete all data" tool out (Metro removes this require when __DEV__ is false).
const devData = __DEV__
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would always be bundled
    (require('./devSampleData') as typeof import('./devSampleData'))
  : null;

export function useSettings() {
  const settings = useLiveRead(() => getSettings(db), ['app_settings']);
  const chooseLearningLanguage = useCallback(
    (language: LearningLanguage) => setLearningLanguage(db, language),
    [],
  );
  const chooseAppLanguage = useCallback((choice: AppLanguageChoice) => {
    setAppLanguage(db, choice);
    void applyAppLanguage(choice);
  }, []);
  const resetLearningLanguage = useCallback(() => clearLearningLanguage(db), []);
  const chooseSessionMinutes = useCallback(
    (minutes: SessionMinutes) => setSessionMinutes(db, minutes),
    [],
  );
  const chooseMemoryTarget = useCallback((target: MemoryTarget) => setMemoryTarget(db, target), []);
  // Development only (see SettingsScreen), so its message is not translated.
  const loadSamples = useCallback(() => {
    if (!devData) return;
    const added = devData.loadSampleData(db, settings.learningLanguage ?? 'ja');
    showToast(`DEV: added ${added} sample cards`);
  }, [settings.learningLanguage]);
  const deleteEverything = useCallback(() => {
    if (!devData) return;
    devData.deleteAllData(db);
    showToast('DEV: deleted all cards, folders, goals and history');
  }, []);
  return {
    ...settings,
    loadSamples,
    deleteEverything,
    chooseLearningLanguage,
    chooseAppLanguage,
    resetLearningLanguage,
    chooseSessionMinutes,
    chooseMemoryTarget,
  };
}
