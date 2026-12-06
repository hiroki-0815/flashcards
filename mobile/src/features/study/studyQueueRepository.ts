// Data access for building study queues: cards joined with their progress. Queries only.
import { and, countDistinct, eq, gte, inArray, isNull } from 'drizzle-orm';

import { cards, reviewLogs, reviewStates, type LearningLanguage } from '@/db/schema';
import type { DbOrTx } from '@/db/types';
import type { Card } from '@/features/cards/cardRepository';

/** null = the language's Inbox; undefined = every card of the language; else these folders. */
export type FolderFilter = readonly string[] | null | undefined;

export type CardWithProgress = {
  card: Card;
  due: Date;
  state: number;
  /** FSRS memory stability in days (0 for a new card) and the last answer (null: none). */
  stability: number;
  lastReview: Date | null;
};

/** Active cards of one language (optionally of some folders) with their progress. */
export function listCardsWithProgress(
  db: DbOrTx,
  language: LearningLanguage,
  folder: FolderFilter,
): CardWithProgress[] {
  const inFolder =
    folder === undefined
      ? undefined
      : folder === null
        ? isNull(cards.folderId)
        : inArray(cards.folderId, [...folder]);
  return (
    db
      .select({
        card: cards,
        due: reviewStates.due,
        state: reviewStates.state,
        stability: reviewStates.stability,
        lastReview: reviewStates.lastReview,
      })
      .from(cards)
      .leftJoin(reviewStates, eq(reviewStates.cardId, cards.id))
      .where(and(eq(cards.language, language), isNull(cards.deletedAt), inFolder))
      .all()
      // A card without a progress row (should not happen) is treated as new, due when added.
      .map((row) => ({
        card: row.card,
        due: row.due ?? row.card.createdAt,
        state: row.state ?? 0,
        stability: row.stability ?? 0,
        lastReview: row.lastReview ?? null,
      }))
  );
}

/** The language's active cards among `ids`, with progress (deleted or unknown ids are left out). */
export function listCardsWithProgressByIds(
  db: DbOrTx,
  language: LearningLanguage,
  ids: readonly string[],
): CardWithProgress[] {
  if (ids.length === 0) return [];
  const wanted = new Set(ids);
  // The whole language's active cards, filtered here: a goal's words can be thousands of ids,
  // more than one SQL statement may list.
  return listCardsWithProgress(db, language, undefined).filter((row) => wanted.has(row.card.id));
}

/** How many never-studied cards of a language got their first answer since `since`. */
export function countCardsFirstStudiedSince(
  db: DbOrTx,
  language: LearningLanguage,
  since: Date,
): number {
  return (
    db
      .select({ value: countDistinct(reviewLogs.cardId) })
      .from(reviewLogs)
      .innerJoin(cards, eq(cards.id, reviewLogs.cardId))
      .where(
        and(
          eq(cards.language, language),
          eq(reviewLogs.stateBefore, 0),
          gte(reviewLogs.reviewedAt, since),
        ),
      )
      .get()?.value ?? 0
  );
}

/** Ids of cards of a language that got their first answer since `since`. */
export function listCardsFirstStudiedSince(
  db: DbOrTx,
  language: LearningLanguage,
  since: Date,
): Set<string> {
  const rows = db
    .selectDistinct({ id: reviewLogs.cardId })
    .from(reviewLogs)
    .innerJoin(cards, eq(cards.id, reviewLogs.cardId))
    .where(
      and(
        eq(cards.language, language),
        eq(reviewLogs.stateBefore, 0),
        gte(reviewLogs.reviewedAt, since),
      ),
    )
    .all();
  return new Set(rows.map((row) => row.id));
}
