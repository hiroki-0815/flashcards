import { useState } from 'react';

import { db } from '@/db/client';
import { useLiveRead } from '@/db/useLiveRead';
import { countAllCards } from '@/features/cards/cardService';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';

import { countDueCards, getAllCards, getDueCards, type StudyScope } from './studyQueueService';

export type { StudyScope };

/** 'due': today's cards (reviews, then new). 'all': every card, for extra practice. */
export type StudyMode = 'due' | 'all';

const PROGRESS_TABLES = ['cards', 'review_states', 'review_logs'];
const scopeKey = (scope: StudyScope) =>
  scope.kind === 'library' ? 'library' : `folder:${scope.folderId ?? 'inbox'}`;

/**
 * The cards for one session, read once when it starts: answers and edits elsewhere never
 * reshuffle a session in progress.
 */
export function useSessionCards(scope: StudyScope, mode: StudyMode) {
  const language = useLearningLanguage();
  const [cards] = useState(() =>
    mode === 'all' ? getAllCards(db, scope, language) : getDueCards(db, scope, language),
  );
  return cards;
}

/** How many cards are due today in a scope (live). */
export function useDueCount(scope: StudyScope) {
  const language = useLearningLanguage();
  return useLiveRead(
    () => countDueCards(db, scope, language),
    PROGRESS_TABLES,
    `${language}:${scopeKey(scope)}`,
  );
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
