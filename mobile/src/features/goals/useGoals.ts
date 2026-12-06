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
  resumeGoal,
  saveGoal,
  type GoalInput,
} from './goalService';
import { getFinalCheckResult } from './finalCheckService';
import { getJourneyProgress } from './journeyService';
import { getGoalWorkload, previewGoal } from './workloadService';

const GOAL_TABLES = [
  'cards',
  'review_states',
  'review_logs',
  'folders',
  'study_plans',
  'study_plan_targets',
];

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

/** New cards a day, minutes and whether it fits, while the learner fills in the form. */
export function useGoalPreview(
  scopes: StudyScope[],
  deadline: DayKey,
  minutesPerDay: number | null,
  /** A goal's chosen words, or null for every word of the places. */
  words: string[] | null = null,
) {
  const language = useLearningLanguage();
  const key = `${language}|${JSON.stringify(scopes)}|${deadline}|${minutesPerDay}|${JSON.stringify(words)}`;
  return useLiveRead(
    () => previewGoal(db, language, { scopes, words, deadline, minutesPerDay }, now()),
    ['cards', 'review_states', 'review_logs', 'app_settings'],
    key,
  );
}

/** Save (may throw AppError), pause, resume and end the goal of the language being learned. */
export function useGoalActions() {
  const language = useLearningLanguage();
  const save = useCallback((input: GoalInput) => saveGoal(db, language, input, now()), [language]);
  const end = useCallback(() => endGoal(db, language, now()), [language]);
  const pause = useCallback(() => pauseGoal(db, language, now()), [language]);
  const resume = useCallback(() => resumeGoal(db, language, now()), [language]);
  return { save, end, pause, resume };
}

/** A goal's latest final check result (live), or null. */
export function useFinalCheckResult(planId: string | null) {
  return useLiveRead(
    () => (planId ? getFinalCheckResult(db, planId) : null),
    ['review_logs', 'study_sessions'],
    planId ?? '',
  );
}

/** An adaptive goal's steps and memory progress (live), or null for other goals. */
export function useJourneyProgress() {
  const language = useLearningLanguage();
  return useLiveRead(() => getJourneyProgress(db, language, now()), GOAL_TABLES, language);
}

/** The active goal's day-by-day forecast (live), or null without one or while paused. */
export function useGoalWorkload() {
  const language = useLearningLanguage();
  return useLiveRead(() => getGoalWorkload(db, language, now()), GOAL_TABLES, language);
}
