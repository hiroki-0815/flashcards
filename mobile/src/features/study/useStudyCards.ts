import { useState } from 'react';

import { db } from '@/db/client';
import { countAllCards, listAllCards, listCards } from '@/features/cards/cardService';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import { useLiveRead } from '@/db/useLiveRead';

/** What a session studies: the whole library, or one folder (null = the Inbox). */
export type StudyScope = { kind: 'library' } | { kind: 'folder'; folderId: string | null };

/**
 * The cards for one session, read once when it starts: edits elsewhere never reshuffle a
 * session in progress. (Newest first for now; 4.4 picks due and new cards.)
 */
export function useSessionCards(scope: StudyScope) {
  const language = useLearningLanguage();
  const [cards] = useState(() =>
    scope.kind === 'library' ? listAllCards(db, language) : listCards(db, scope.folderId, language),
  );
  return cards;
}

/** How many cards the library of the language being learned has (live). */
export function useLibraryCardCount() {
  const language = useLearningLanguage();
  return useLiveRead(() => countAllCards(db, language), ['cards'], language);
}
