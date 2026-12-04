// Hooks connecting screens to study goals (Task 7B.1).
import { useCallback } from 'react';

import { db } from '@/db/client';
import { useLiveRead } from '@/db/useLiveRead';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import type { StudyScope } from '@/features/study/studyScope';
import { now } from '@/lib/clock';

import type { DayKey } from './goalPlan';
import { getGoal, getGoalProgress, previewDailyNew, removeGoal, saveGoal } from './goalService';

const GOAL_TABLES = ['cards', 'review_states', 'review_logs', 'app_settings', 'folders'];

/** Today's progress against the goal of the language being learned (live), or null. */
export function useGoalProgress() {
  const language = useLearningLanguage();
  return useLiveRead(() => getGoalProgress(db, language, now()), GOAL_TABLES, language);
}

/** The saved goal, for the form (read once per language). */
export function useSavedGoal() {
  const language = useLearningLanguage();
  return useLiveRead(() => getGoal(db, language), ['app_settings'], language);
}

/** What a goal would ask per day, while the learner fills in the form. */
export function useGoalPreview(scope: StudyScope, deadline: DayKey) {
  const language = useLearningLanguage();
  const key = `${language}|${JSON.stringify(scope)}|${deadline}`;
  return useLiveRead(
    () => previewDailyNew(db, language, { scope, deadline }, now()),
    ['cards', 'review_states'],
    key,
  );
}

/** Save (may throw AppError) and remove the goal of the language being learned. */
export function useGoalActions() {
  const language = useLearningLanguage();
  const save = useCallback(
    (scope: StudyScope, deadline: DayKey) => saveGoal(db, language, { scope, deadline }, now()),
    [language],
  );
  const remove = useCallback(() => removeGoal(db, language), [language]);
  return { save, remove };
}
