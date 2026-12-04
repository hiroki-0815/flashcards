import { useState } from 'react';

import { db } from '@/db/client';
import { useLiveRead } from '@/db/useLiveRead';
import { countAllCards } from '@/features/cards/cardService';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import { now } from '@/lib/clock';

import { getTodayStats } from './statsService';
import { getAllCards, type StudyScope } from './studyQueueService';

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

/** How many cards a scope has at all (read once). */
export function useScopeCardCount(scope: StudyScope) {
  const language = useLearningLanguage();
  const [count] = useState(() => getAllCards(db, scope, language).length);
  return count;
}
