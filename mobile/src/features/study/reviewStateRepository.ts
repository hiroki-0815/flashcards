// Data access for learning progress (review_states) and the answer history (review_logs).
import { count, eq, sql } from 'drizzle-orm';

import { reviewLogs, reviewStates, type LearningLanguage } from '@/db/schema';
import type { DbOrTx } from '@/db/types';

export type ReviewStateRow = typeof reviewStates.$inferSelect;
export type ReviewLogRow = typeof reviewLogs.$inferSelect;

/** Progress row for a never-reviewed card, due immediately (ts-fsrs State.New = 0). */
export function insertNewReviewState(db: DbOrTx, cardId: string, now: Date) {
  db.insert(reviewStates).values({ cardId, due: now, state: 0, updatedAt: now }).run();
}

export function findReviewState(db: DbOrTx, cardId: string): ReviewStateRow | undefined {
  return db.select().from(reviewStates).where(eq(reviewStates.cardId, cardId)).get();
}

/** Writes a card's progress, creating the row if it is missing. */
export function saveReviewState(db: DbOrTx, row: ReviewStateRow) {
  const { cardId, ...values } = row;
  db.insert(reviewStates)
    .values(row)
    .onConflictDoUpdate({ target: reviewStates.cardId, set: values })
    .run();
}

export function insertReviewLog(db: DbOrTx, row: typeof reviewLogs.$inferInsert) {
  db.insert(reviewLogs).values(row).run();
}

/** How many answers were ever given for a card. */
export function countReviewLogs(db: DbOrTx, cardId: string): number {
  return (
    db.select({ value: count() }).from(reviewLogs).where(eq(reviewLogs.cardId, cardId)).get()
      ?.value ?? 0
  );
}

/** The rating (1 Again … 4 Easy) of each card's most recent answer, for one language. */
export function listLastRatings(db: DbOrTx, language: LearningLanguage): Map<string, number> {
  // Latest answer per card; on equal times the row written last wins.
  const rows = db.all<{ cardId: string; rating: number }>(sql`
    SELECT card_id AS cardId, rating FROM (
      SELECT l.card_id, l.rating,
             ROW_NUMBER() OVER (PARTITION BY l.card_id ORDER BY l.reviewed_at DESC, l.rowid DESC) AS n
      FROM review_logs l
      JOIN cards c ON c.id = l.card_id
      WHERE c.language = ${language}
    ) WHERE n = 1
  `);
  return new Map(rows.map((row) => [row.cardId, row.rating]));
}
