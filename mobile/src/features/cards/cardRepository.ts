// Data access for cards: Drizzle queries only. Rules and validation live in cardService.ts.
import { and, asc, count, desc, eq, isNull, min } from 'drizzle-orm';

import { cards, type LearningLanguage } from '@/db/schema';
import type { DbOrTx } from '@/db/types';

export type Card = typeof cards.$inferSelect;
export type NewCardRow = typeof cards.$inferInsert;
export type CardContentRow = Partial<
  Pick<Card, 'term' | 'termNormalized' | 'reading' | 'meaning' | 'examples' | 'nuance' | 'notes'>
>;

const active = (id: string) => and(eq(cards.id, id), isNull(cards.deletedAt));

const inPlace = (folderId: string | null, language: LearningLanguage) =>
  and(
    folderId === null ? isNull(cards.folderId) : eq(cards.folderId, folderId),
    eq(cards.language, language),
    isNull(cards.deletedAt),
  );

export function insertCard(db: DbOrTx, row: NewCardRow) {
  db.insert(cards).values(row).run();
}

/** One active card as an unexecuted query, so a screen can watch it live (`useLiveQuery`). */
export function activeCardQuery(db: DbOrTx, id: string) {
  return db.select().from(cards).where(active(id)).limit(1);
}

export function findActiveCard(db: DbOrTx, id: string): Card | undefined {
  return activeCardQuery(db, id).get();
}

/**
 * Active cards of one learning language in a folder (null = that language's Inbox), in the
 * learner's order (position; equal positions newest first), as an unexecuted query so screens
 * can watch it live (`useLiveQuery`).
 */
export function activeCardsQuery(db: DbOrTx, folderId: string | null, language: LearningLanguage) {
  return db
    .select()
    .from(cards)
    .where(inPlace(folderId, language))
    .orderBy(asc(cards.position), desc(cards.createdAt), desc(cards.id));
}

/** The lowest position in a folder (null = Inbox), or null when it has no cards. */
export function topCardPosition(
  db: DbOrTx,
  folderId: string | null,
  language: LearningLanguage,
): number | null {
  return (
    db
      .select({ value: min(cards.position) })
      .from(cards)
      .where(inPlace(folderId, language))
      .get()?.value ?? null
  );
}

/** Sets an active card's place in its list; returns rows changed. */
export function setCardPosition(db: DbOrTx, id: string, position: number, now: Date) {
  return db.update(cards).set({ position, updatedAt: now }).where(active(id)).run().changes;
}

export function listActiveCards(
  db: DbOrTx,
  folderId: string | null,
  language: LearningLanguage,
): Card[] {
  return activeCardsQuery(db, folderId, language).all();
}

/** Every active card of one learning language (all folders and the Inbox), newest first. */
export function listActiveCardsInLanguage(db: DbOrTx, language: LearningLanguage): Card[] {
  return db
    .select()
    .from(cards)
    .where(and(eq(cards.language, language), isNull(cards.deletedAt)))
    .orderBy(desc(cards.createdAt), desc(cards.id))
    .all();
}

export function countActiveCardsInLanguage(db: DbOrTx, language: LearningLanguage): number {
  return (
    db
      .select({ value: count() })
      .from(cards)
      .where(and(eq(cards.language, language), isNull(cards.deletedAt)))
      .get()?.value ?? 0
  );
}

/** Returns how many active rows changed (0 = not found or deleted). */
export function updateActiveCard(db: DbOrTx, id: string, values: CardContentRow, now: Date) {
  return db
    .update(cards)
    .set({ ...values, updatedAt: now })
    .where(active(id))
    .run().changes;
}

/** Puts an active card in a folder (null = Inbox) at the given position; returns rows changed. */
export function setActiveCardFolder(
  db: DbOrTx,
  id: string,
  folderId: string | null,
  position: number,
  now: Date,
) {
  return db.update(cards).set({ folderId, position, updatedAt: now }).where(active(id)).run()
    .changes;
}

/** Soft delete: the row stays (for sync and undo); returns rows changed. */
export function softDeleteCard(db: DbOrTx, id: string, now: Date) {
  return db.update(cards).set({ deletedAt: now, updatedAt: now }).where(active(id)).run().changes;
}

/** True if any card was ever saved (deleted ones included). */
export function hasAnyCardRows(db: DbOrTx): boolean {
  return db.select({ id: cards.id }).from(cards).limit(1).get() !== undefined;
}

export function cardRowExists(db: DbOrTx, id: string): boolean {
  return db.select({ id: cards.id }).from(cards).where(eq(cards.id, id)).get() !== undefined;
}
