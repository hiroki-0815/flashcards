// Data access for Today's numbers. Queries only.
import { and, countDistinct, eq, gte } from 'drizzle-orm';

import { cards, reviewLogs, type LearningLanguage } from '@/db/schema';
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
