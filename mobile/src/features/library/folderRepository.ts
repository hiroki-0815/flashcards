// Data access for folders: Drizzle queries only. Rules live in folderService.ts.
import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';

import { cards, folders, type LearningLanguage } from '@/db/schema';
import type { DbOrTx } from '@/db/types';

export type Folder = typeof folders.$inferSelect;
export type FolderSummary = { id: string; name: string; cardCount: number };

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

/** One language's top-level folders with their active card counts, by name (A = a). */
export function listRootFolderSummaries(db: DbOrTx, language: LearningLanguage): FolderSummary[] {
  return db
    .select({ id: folders.id, name: folders.name, cardCount: count(cards.id) })
    .from(folders)
    .leftJoin(cards, and(eq(cards.folderId, folders.id), isNull(cards.deletedAt)))
    .where(and(isNull(folders.parentId), eq(folders.language, language), isNull(folders.deletedAt)))
    .groupBy(folders.id)
    .orderBy(sql`${folders.name} COLLATE NOCASE`, folders.id)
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

export function countActiveCardsInFolder(db: DbOrTx, folderId: string): number {
  return (
    db
      .select({ value: count() })
      .from(cards)
      .where(and(eq(cards.folderId, folderId), isNull(cards.deletedAt)))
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
