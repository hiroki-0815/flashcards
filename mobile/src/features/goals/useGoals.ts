// Hooks connecting screens to study goals (Task 7B.1).
import { useCallback } from 'react';

import { db } from '@/db/client';
import { useLiveRead } from '@/db/useLiveRead';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import type { StudyScope } from '@/features/study/studyScope';
import { now } from '@/lib/clock';

import type { DayKey } from './goalPlan';
import {
  endGoal,
  getGoal,
  getGoalProgress,
  pauseGoal,
  previewDailyNew,
  resumeGoal,
  saveGoal,
} from './goalService';

const GOAL_TABLES = ['cards', 'review_states', 'review_logs', 'folders', 'study_plans', 'study_plan_targets'];

/** Today's progress against the goal of the language being learned (live), or null. */
export function useGoalProgress() {
  const language = useLearningLanguage();
  return useLiveRead(() => getGoalProgress(db, language, now()), GOAL_TABLES, language);
}

/** The saved goal, for the form (read once per language). */
export function useSavedGoal() {
  const language = useLearningLanguage();
  return useLiveRead(() => getGoal(db, language), ['study_plans', 'study_plan_targets'], language);
}

/** What a goal would ask per day, while the learner fills in the form. */
export function useGoalPreview(scopes: StudyScope[], deadline: DayKey) {
  const language = useLearningLanguage();
  const key = `${language}|${JSON.stringify(scopes)}|${deadline}`;
  return useLiveRead(
    () => previewDailyNew(db, language, { scopes, deadline }, now()),
    ['cards', 'review_states'],
    key,
  );
}

/** Save (may throw AppError), pause, resume and end the goal of the language being learned. */
export function useGoalActions() {
  const language = useLearningLanguage();
  const save = useCallback(
    (scopes: StudyScope[], deadline: DayKey) => saveGoal(db, language, { scopes, deadline }, now()),
    [language],
  );
  const end = useCallback(() => endGoal(db, language, now()), [language]);
  const pause = useCallback(() => pauseGoal(db, language, now()), [language]);
  const resume = useCallback(() => resumeGoal(db, language, now()), [language]);
  return { save, end, pause, resume };
}
