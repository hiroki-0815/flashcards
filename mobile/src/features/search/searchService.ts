// Search and browsing (core layer): the learner's own library, in the language being learned.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import type { Card } from '@/features/cards/cardRepository';
import { activeSubtreeIds, listActiveFolderNames } from '@/features/library/folderRepository';

import { browse, type BrowseOptions } from './browse';
import { listCardsForBrowsing } from './searchRepository';

/** A listed card and the name of its folder (null = the Inbox). */
export type SearchResult = { card: Card; folderName: string | null };

/** Cards fitting the query and filters, in the chosen order (see browse.ts). */
export function browseLibrary(
  db: Db,
  language: LearningLanguage,
  options: BrowseOptions,
  now: Date = new Date(),
): SearchResult[] {
  const rows = listCardsForBrowsing(db, language).map((row) => ({
    ...row.card,
    state: row.state,
    due: row.due,
    lapses: row.lapses,
    stability: row.stability,
    lastReview: row.lastReview,
    card: row.card,
  }));
  const folderNames = listActiveFolderNames(db, language);
  const inFolder = new Set(
    typeof options.folder === 'string' ? activeSubtreeIds(db, options.folder) : [],
  );
  return browse(rows, options, now, inFolder).map(({ card }) => ({
    card,
    folderName: card.folderId ? (folderNames.get(card.folderId) ?? null) : null,
  }));
}

/** Plain search: every card matching `query`, best match first. */
export function searchCards(db: Db, language: LearningLanguage, query: string): SearchResult[] {
  return browseLibrary(db, language, { query, status: 'all', folder: 'all', sort: null });
}
