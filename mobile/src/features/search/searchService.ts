// Search (core layer): the learner's own library, in the language being learned.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import type { Card } from '@/features/cards/cardRepository';
import { listAllCards } from '@/features/cards/cardService';
import { listActiveFolderNames } from '@/features/library/folderRepository';

import { matchCards } from './matchCards';

/** A found card and the name of its folder (null = the Inbox). */
export type SearchResult = { card: Card; folderName: string | null };

/** Active cards of a language matching `query`, best first (see matchCards). */
export function searchCards(db: Db, language: LearningLanguage, query: string): SearchResult[] {
  if (!query.trim()) return [];
  const folderNames = listActiveFolderNames(db, language);
  return matchCards(listAllCards(db, language), query).map((card) => ({
    card,
    folderName: card.folderId ? (folderNames.get(card.folderId) ?? null) : null,
  }));
}
