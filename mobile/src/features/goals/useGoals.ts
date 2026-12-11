// Hooks connecting screens to study goals (Task 7B.1).
import { useCallback } from 'react';

import { db } from '@/db/client';
import { useLiveRead } from '@/db/useLiveRead';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import type { StudyScope } from '@/features/study/studyScope';
import { now } from '@/lib/clock';

import type { DayKey } from './goalPlan';
import {
  cardsOf,
  endGoal,
  getGoal,
  getGoalProgress,
  goalCards,
  pauseGoal,
  resumeGoal,
  saveGoal,
  type GoalInput,
} from './goalService';
import {
  continueGoal,
  getCelebration,
  getLastAchievement,
  markCelebrated,
  type Celebration,
} from './completionService';
import { getFinalCheckResult } from './finalCheckService';
import { getJourneyProgress } from './journeyService';
import { forecastAdaptiveGoal, getGoalWorkload } from './workloadService';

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

/**
 * The form's word counts: the goal's words, and every word of its places (they differ for a
 * goal with fewer words). Reads only; no forecast.
 */
export function useGoalWordCounts(scopes: StudyScope[], words: string[] | null) {
  const language = useLearningLanguage();
  const key = `${language}|${JSON.stringify(scopes)}|${JSON.stringify(words)}`;
  return useLiveRead(
    () => ({
      total: goalCards(db, language, { scopes, words }).length,
      wordsInPlaces: cardsOf(db, language, scopes).length,
    }),
    ['cards', 'folders'],
    key,
  );
}

/**
 * "At my own pace" for the form: the estimated day every word is first studied at
 * `minutesPerDay`, from the adaptive forecast (null: none within a year). Not worked out
 * (undefined) without a daily time or when the learner keeps a deadline.
 */
export function useOwnPaceEstimate(
  scopes: StudyScope[],
  minutesPerDay: number | null,
  words: string[] | null,
  enabled: boolean,
): DayKey | null | undefined {
  const language = useLearningLanguage();
  const key = `own|${language}|${JSON.stringify(scopes)}|${minutesPerDay}|${JSON.stringify(words)}|${enabled}`;
  return useLiveRead(
    () =>
      enabled && minutesPerDay !== null
        ? forecastAdaptiveGoal(db, language, { scopes, words, minutesPerDay }, now()).allStartedOn
        : undefined,
    ['cards', 'review_states', 'review_logs', 'app_settings'],
    key,
  );
}

/**
 * Save (may throw AppError), pause, resume, end or continue (after its deadline, at `minutes`)
 * the goal of the language being learned.
 */
export function useGoalActions() {
  const language = useLearningLanguage();
  const save = useCallback((input: GoalInput) => saveGoal(db, language, input, now()), [language]);
  const end = useCallback(() => endGoal(db, language, now()), [language]);
  const pause = useCallback(() => pauseGoal(db, language, now()), [language]);
  const resume = useCallback(() => resumeGoal(db, language, now()), [language]);
  const continueLearning = useCallback(
    (minutes: number) => continueGoal(db, language, minutes, now()),
    [language],
  );
  return { save, end, pause, resume, continueLearning };
}

/** The memory milestone to celebrate (live), or null; `done` marks it shown (once). */
export function useCelebration() {
  const language = useLearningLanguage();
  const celebration = useLiveRead(() => getCelebration(db, language), GOAL_TABLES, language);
  const done = useCallback((c: Celebration) => markCelebrated(db, c), []);
  return { celebration, done };
}

/** The last goal achieved (live), or null. */
export function useLastAchievement() {
  const language = useLearningLanguage();
  return useLiveRead(() => getLastAchievement(db, language), ['study_plans'], language);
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
