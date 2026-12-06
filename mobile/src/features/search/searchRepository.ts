// Data access for the Search tab: active cards with their learning progress. Queries only.
import { and, eq, isNull } from 'drizzle-orm';

import { cards, reviewStates, type LearningLanguage } from '@/db/schema';
import type { DbOrTx } from '@/db/types';
import type { Card } from '@/features/cards/cardRepository';

export type CardForBrowsing = {
  card: Card;
  state: number;
  due: Date;
  /** FSRS memory stability (days) and the last answer (null: none). */
  stability: number;
  lastReview: Date | null;
  lapses: number;
};

export function listCardsForBrowsing(db: DbOrTx, language: LearningLanguage): CardForBrowsing[] {
  return (
    db
      .select({
        card: cards,
        state: reviewStates.state,
        due: reviewStates.due,
        lapses: reviewStates.lapses,
        stability: reviewStates.stability,
        lastReview: reviewStates.lastReview,
      })
      .from(cards)
      .leftJoin(reviewStates, eq(reviewStates.cardId, cards.id))
      .where(and(eq(cards.language, language), isNull(cards.deletedAt)))
      .all()
      // A card without a progress row (should not happen) counts as new.
      .map((row) => ({
        card: row.card,
        state: row.state ?? 0,
        due: row.due ?? row.card.createdAt,
        lapses: row.lapses ?? 0,
        stability: row.stability ?? 0,
        lastReview: row.lastReview ?? null,
      }))
  );
}
