import { reviewStates } from '@/db/schema';
import type { DbOrTx } from '@/db/types';

/** Progress row for a never-reviewed card, due immediately (ts-fsrs State.New = 0). */
export function insertNewReviewState(db: DbOrTx, cardId: string, now: Date) {
  db.insert(reviewStates).values({ cardId, due: now, state: 0, updatedAt: now }).run();
}
