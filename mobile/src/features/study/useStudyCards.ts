import { db } from '@/db/client';
import { useLiveRead } from '@/db/useLiveRead';
import { countAllCards } from '@/features/cards/cardService';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import { now } from '@/lib/clock';

import { getTodayPlan } from './dailyPlanService';
import { getTodayStats } from './statsService';
import type { StudyScope } from './studyQueueService';

export type { StudyScope };
export type { StudyMode } from './studySessionService';

const PROGRESS_TABLES = ['cards', 'review_states', 'review_logs'];
/** Today's numbers for the language being learned (live). */
export function useTodayStats() {
  const language = useLearningLanguage();
  return useLiveRead(() => getTodayStats(db, language, now()), PROGRESS_TABLES, language);
}

/** How many cards the library of the language being learned has (live). */
export function useLibraryCardCount() {
  const language = useLearningLanguage();
  return useLiveRead(() => countAllCards(db, language), ['cards'], language);
}

/** Tables today's list reads: cards, progress, answers and the goal. */
const PLAN_TABLES = [...PROGRESS_TABLES, 'folders', 'study_plans', 'study_plan_targets'];

/** Today's list for the language being learned (live): done, left, minutes. */
export function useTodayPlan() {
  const language = useLearningLanguage();
  return useLiveRead(() => getTodayPlan(db, language, now()), PLAN_TABLES, language);
}
