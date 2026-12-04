import { useCallback } from 'react';

import { db } from '@/db/client';
import type { LearningLanguage } from '@/db/schema';
import { useLiveRead } from '@/db/useLiveRead';

import { applyAppLanguage } from './startup';
import {
  clearLearningLanguage,
  getSettings,
  setAppLanguage,
  setLearningLanguage,
  setSessionMinutes,
  type AppLanguageChoice,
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
  return {
    ...settings,
    chooseLearningLanguage,
    chooseAppLanguage,
    resetLearningLanguage,
    chooseSessionMinutes,
  };
}
