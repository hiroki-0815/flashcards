// Data access for Today's numbers. Queries only.
import { and, count, countDistinct, eq, gte, isNull } from 'drizzle-orm';

import { cards, reviewLogs, reviewStates, type LearningLanguage } from '@/db/schema';
import type { DbOrTx } from '@/db/types';

/** When each answer of a language was given (oldest included; deleted cards too). */
export function listAnswerTimes(db: DbOrTx, language: LearningLanguage): Date[] {
  return db
    .select({ at: reviewLogs.reviewedAt })
    .from(reviewLogs)
    .innerJoin(cards, eq(cards.id, reviewLogs.cardId))
    .where(eq(cards.language, language))
    .all()
    .map((row) => row.at);
}

/** Different cards of a language answered since `since`. */
export function countCardsAnsweredSince(
  db: DbOrTx,
  language: LearningLanguage,
  since: Date,
): number {
  return (
    db
      .select({ value: countDistinct(reviewLogs.cardId) })
      .from(reviewLogs)
      .innerJoin(cards, eq(cards.id, reviewLogs.cardId))
      .where(and(eq(cards.language, language), gte(reviewLogs.reviewedAt, since)))
      .get()?.value ?? 0
  );
}

/** Active cards of a language in the long-term Review stage (ts-fsrs State.Review = 2). */
export function countLearnedCards(db: DbOrTx, language: LearningLanguage): number {
  return (
    db
      .select({ value: count() })
      .from(cards)
      .innerJoin(reviewStates, eq(reviewStates.cardId, cards.id))
      .where(and(eq(cards.language, language), isNull(cards.deletedAt), eq(reviewStates.state, 2)))
      .get()?.value ?? 0
  );
}
