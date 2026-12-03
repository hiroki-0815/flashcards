// Data access for learning progress (review_states) and the answer history (review_logs).
import { count, eq } from 'drizzle-orm';

import { reviewLogs, reviewStates } from '@/db/schema';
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
