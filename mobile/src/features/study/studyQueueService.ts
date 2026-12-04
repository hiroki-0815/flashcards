// Which cards a session studies (core layer). Ordering rules live in queue.ts.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import type { Card } from '@/features/cards/cardRepository';
import { activeSubtreeIds } from '@/features/library/folderRepository';

import { buildQueue, NEW_CARDS_PER_DAY, orderAllCards, startOfLocalDay } from './queue';
import { countCardsFirstStudiedSince, listCardsWithProgress } from './studyQueueRepository';

/** What a session studies: the whole library, or one folder and its subfolders (null = the Inbox). */
export type StudyScope = { kind: 'library' } | { kind: 'folder'; folderId: string | null };

/** A folder is studied with everything below it (3.2); null = the Inbox. */
const folderOf = (db: Db, scope: StudyScope) =>
  scope.kind === 'library'
    ? undefined
    : scope.folderId === null
      ? null
      : activeSubtreeIds(db, scope.folderId);

/**
 * Today's cards for a scope, in study order: due reviews, then new cards. New cards share one
 * daily allowance per language, whichever folder they are studied from.
 */
export function getDueCards(
  db: Db,
  scope: StudyScope,
  language: LearningLanguage,
  now: Date = new Date(),
): Card[] {
  const rows = listCardsWithProgress(db, language, folderOf(db, scope));
  const newCardsLeft =
    NEW_CARDS_PER_DAY - countCardsFirstStudiedSince(db, language, startOfLocalDay(now));
  const ids = buildQueue(
    rows.map(({ card, due, state }) => ({ id: card.id, due, state, createdAt: card.createdAt })),
    now,
    newCardsLeft,
  );
  const byId = new Map(rows.map((row) => [row.card.id, row.card]));
  return ids.map((id) => byId.get(id)!);
}

export function countDueCards(
  db: Db,
  scope: StudyScope,
  language: LearningLanguage,
  now: Date = new Date(),
): number {
  return getDueCards(db, scope, language, now).length;
}

/**
 * Every card of a scope, in study order (orderAllCards): what a session goes through. Today's
 * cards come first, so a short session spends its time where memory is weakest.
 */
export function getStudyCards(
  db: Db,
  scope: StudyScope,
  language: LearningLanguage,
  now: Date = new Date(),
): Card[] {
  const rows = listCardsWithProgress(db, language, folderOf(db, scope));
  const newCardsLeft =
    NEW_CARDS_PER_DAY - countCardsFirstStudiedSince(db, language, startOfLocalDay(now));
  const ids = orderAllCards(
    rows.map(({ card, due, state }) => ({ id: card.id, due, state, createdAt: card.createdAt })),
    now,
    newCardsLeft,
  );
  const byId = new Map(rows.map((row) => [row.card.id, row.card]));
  return ids.map((id) => byId.get(id)!);
}
