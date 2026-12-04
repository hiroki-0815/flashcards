// Data access for folders: Drizzle queries only. Rules live in folderService.ts.
import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';

import { cards, folders, type LearningLanguage } from '@/db/schema';
import type { DbOrTx } from '@/db/types';

export type Folder = typeof folders.$inferSelect;

const activeFolder = (id: string) => and(eq(folders.id, id), isNull(folders.deletedAt));

/** A folder that exists and is not deleted, or undefined. */
export function findActiveFolder(db: DbOrTx, id: string): Folder | undefined {
  return db.select().from(folders).where(activeFolder(id)).get();
}

/** Active folders of one learning language directly inside `parentId` (null = top level). */
export function listActiveChildFolders(
  db: DbOrTx,
  parentId: string | null,
  language: LearningLanguage,
): Folder[] {
  return db
    .select()
    .from(folders)
    .where(
      and(
        parentId === null ? isNull(folders.parentId) : eq(folders.parentId, parentId),
        eq(folders.language, language),
        isNull(folders.deletedAt),
      ),
    )
    .all();
}

/** Number of active cards in one language's Inbox (its cards without a folder). */
export function countInboxCards(db: DbOrTx, language: LearningLanguage): number {
  return (
    db
      .select({ value: count() })
      .from(cards)
      .where(and(isNull(cards.folderId), eq(cards.language, language), isNull(cards.deletedAt)))
      .get()?.value ?? 0
  );
}

/** The folder and all active folders below it (any depth), as ids. */
export function activeSubtreeIds(db: DbOrTx, folderId: string): string[] {
  const rows = db.all<{ id: string }>(sql`
    WITH RECURSIVE subtree(id) AS (
      SELECT id FROM folders WHERE id = ${folderId} AND deleted_at IS NULL
      UNION
      SELECT f.id FROM folders f JOIN subtree s ON f.parent_id = s.id WHERE f.deleted_at IS NULL
    )
    SELECT id FROM subtree`);
  return rows.map((r) => r.id);
}

export function insertFolder(db: DbOrTx, row: typeof folders.$inferInsert) {
  db.insert(folders).values(row).run();
}

export function renameActiveFolder(db: DbOrTx, id: string, name: string, now: Date) {
  db.update(folders).set({ name, updatedAt: now }).where(activeFolder(id)).run();
}

export function softDeleteFolders(db: DbOrTx, ids: string[], now: Date) {
  db.update(folders)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(inArray(folders.id, ids), isNull(folders.deletedAt)))
    .run();
}

/** Moves the active cards of these folders to the Inbox. Progress rows are not touched. */
export function moveCardsToInbox(db: DbOrTx, folderIds: string[], now: Date) {
  db.update(cards)
    .set({ folderId: null, updatedAt: now })
    .where(and(inArray(cards.folderId, folderIds), isNull(cards.deletedAt)))
    .run();
}

/** True if any folder was ever created (deleted ones included). */
export function hasAnyFolderRows(db: DbOrTx): boolean {
  return db.select({ id: folders.id }).from(folders).limit(1).get() !== undefined;
}

export function folderRowExists(db: DbOrTx, id: string): boolean {
  return db.select({ id: folders.id }).from(folders).where(eq(folders.id, id)).get() !== undefined;
}

/** Names of every active folder of one learning language, by id (e.g. to label search results). */
export function listActiveFolderNames(db: DbOrTx, language: LearningLanguage): Map<string, string> {
  const rows = db
    .select({ id: folders.id, name: folders.name })
    .from(folders)
    .where(and(eq(folders.language, language), isNull(folders.deletedAt)))
    .all();
  return new Map(rows.map((row) => [row.id, row.name]));
}

/** Every active folder of one learning language, flat (id, name, parent). */
export function listActiveFolderRows(db: DbOrTx, language: LearningLanguage) {
  return db
    .select({
      id: folders.id,
      name: folders.name,
      parentId: folders.parentId,
      sortOrder: folders.sortOrder,
    })
    .from(folders)
    .where(and(eq(folders.language, language), isNull(folders.deletedAt)))
    .all();
}

/** Active cards directly in each folder of one language (folders without cards are absent). */
export function countCardsByFolder(db: DbOrTx, language: LearningLanguage): Map<string, number> {
  const rows = db
    .select({ folderId: cards.folderId, value: count() })
    .from(cards)
    .where(and(eq(cards.language, language), isNull(cards.deletedAt)))
    .groupBy(cards.folderId)
    .all();
  return new Map(
    rows.filter((r) => r.folderId !== null).map((r) => [r.folderId as string, r.value]),
  );
}

/** Active cards in these folders. */
export function countActiveCardsInFolders(db: DbOrTx, folderIds: string[]): number {
  if (folderIds.length === 0) return 0;
  return (
    db
      .select({ value: count() })
      .from(cards)
      .where(and(inArray(cards.folderId, folderIds), isNull(cards.deletedAt)))
      .get()?.value ?? 0
  );
}

/** How many folders are above this one (0 = top level). */
export function folderDepth(db: DbOrTx, folderId: string): number {
  const row = db.get<{ depth: number }>(sql`
    WITH RECURSIVE up(id, parent_id, depth) AS (
      SELECT id, parent_id, 0 FROM folders WHERE id = ${folderId}
      UNION ALL
      SELECT f.id, f.parent_id, up.depth + 1 FROM folders f JOIN up ON f.id = up.parent_id
      WHERE up.depth < 100
    )
    SELECT max(depth) AS depth FROM up`);
  return row?.depth ?? 0;
}

/** Saves the learner's order of some folders (one row each). */
export function setFolderSortOrders(
  db: DbOrTx,
  orders: readonly { id: string; sortOrder: number }[],
  now: Date,
) {
  for (const { id, sortOrder } of orders) {
    db.update(folders).set({ sortOrder, updatedAt: now }).where(activeFolder(id)).run();
  }
}
