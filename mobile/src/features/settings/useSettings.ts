import { useCallback } from 'react';

import { db } from '@/db/client';
import type { LearningLanguage } from '@/db/schema';
import { useLiveRead } from '@/db/useLiveRead';

import { showToast } from '@/lib/toast';

import { deleteAllData, loadSampleData } from './devSampleData';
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
    const added = loadSampleData(db, settings.learningLanguage ?? 'ja');
    showToast(`DEV: added ${added} sample cards`);
  }, [settings.learningLanguage]);
  const deleteEverything = useCallback(() => {
    deleteAllData(db);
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
