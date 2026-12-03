// Data access for cards: Drizzle queries only. Rules and validation live in cardService.ts.
import { and, count, desc, eq, isNull } from 'drizzle-orm';

import { cards } from '@/db/schema';
import type { DbOrTx } from '@/db/types';

export type Card = typeof cards.$inferSelect;
export type NewCardRow = typeof cards.$inferInsert;
export type CardContentRow = Partial<
  Pick<Card, 'term' | 'termNormalized' | 'reading' | 'meaning' | 'examples' | 'nuance' | 'notes'>
>;

const active = (id: string) => and(eq(cards.id, id), isNull(cards.deletedAt));

export function insertCard(db: DbOrTx, row: NewCardRow) {
  db.insert(cards).values(row).run();
}

export function findActiveCard(db: DbOrTx, id: string): Card | undefined {
  return db.select().from(cards).where(active(id)).get();
}

/** Active cards in a folder (null = Inbox), newest first. */
export function listActiveCards(db: DbOrTx, folderId: string | null): Card[] {
  return db
    .select()
    .from(cards)
    .where(
      and(
        folderId === null ? isNull(cards.folderId) : eq(cards.folderId, folderId),
        isNull(cards.deletedAt),
      ),
    )
    .orderBy(desc(cards.createdAt), desc(cards.id))
    .all();
}

/**
 * Number of active Inbox cards, as an unexecuted query so screens can watch it live
 * (`useLiveQuery`); call `.get()` to run it once.
 */
export function inboxCardCountQuery(db: DbOrTx) {
  return db
    .select({ value: count() })
    .from(cards)
    .where(and(isNull(cards.folderId), isNull(cards.deletedAt)));
}

/** Returns how many active rows changed (0 = not found or deleted). */
export function updateActiveCard(db: DbOrTx, id: string, values: CardContentRow, now: Date) {
  return db
    .update(cards)
    .set({ ...values, updatedAt: now })
    .where(active(id))
    .run().changes;
}

/** Soft delete: the row stays (for sync and undo); returns rows changed. */
export function softDeleteCard(db: DbOrTx, id: string, now: Date) {
  return db
    .update(cards)
    .set({ deletedAt: now, updatedAt: now })
    .where(active(id))
    .run().changes;
}

export function cardRowExists(db: DbOrTx, id: string): boolean {
  return db.select({ id: cards.id }).from(cards).where(eq(cards.id, id)).get() !== undefined;
}
