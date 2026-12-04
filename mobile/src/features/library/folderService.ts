// Folder rules (core layer). Queries live in folderRepository.ts.
// Folders nest (3.2): each points to its parent. Deleting removes the whole subtree; its cards
// move to the Inbox.
import { newId } from '@/db/ids';
import type { LearningLanguage } from '@/db/schema';
import type { Db, DbOrTx } from '@/db/types';
import { normalizeTerm } from '@/lib/text';
import { AppError } from '@/lib/errors';

import {
  activeSubtreeIds,
  countActiveCardsInFolders,
  countCardsByFolder,
  findActiveFolder,
  folderDepth,
  folderRowExists,
  insertFolder,
  listActiveChildFolders,
  listActiveFolderRows,
  moveCardsToInbox,
  renameActiveFolder,
  setFolderSortOrders,
  softDeleteFolders,
  type Folder,
} from './folderRepository';
import { buildFolderTree, compareFolders, type FolderNode } from './folderTree';

export type { Folder, FolderNode };

export const FOLDER_NAME_MAX_LENGTH = 50;

/** Levels of folders, the top level included: 駅 › 乗り換え › … at most 5 deep. */
export const MAX_FOLDER_LEVELS = 5;

/** True if a folder at this depth (0 = top level) may get folders inside it. */
export function canHoldSubfolders(depth: number): boolean {
  return depth + 1 < MAX_FOLDER_LEVELS;
}

/**
 * Trimmed name with runs of spaces collapsed, or an AppError. Length counts characters as
 * people see them in most cases (code points), so 「駅」 and "📁" are 1 each.
 */
function cleanName(name: string): string {
  const cleaned = name.trim().replace(/\s+/g, ' ');
  if (!cleaned) throw new AppError('folder/name-empty');
  if ([...cleaned].length > FOLDER_NAME_MAX_LENGTH) throw new AppError('folder/name-too-long');
  return cleaned;
}

/** Same rule as card search keys: full/half width and upper/lower case don't matter. */
const nameKey = (name: string) => normalizeTerm(name);

function assertNameFree(
  db: DbOrTx,
  parentId: string | null,
  language: LearningLanguage,
  name: string,
  exceptId?: string,
) {
  const key = nameKey(name);
  const taken = listActiveChildFolders(db, parentId, language).some(
    (folder) => folder.id !== exceptId && nameKey(folder.name) === key,
  );
  if (taken) throw new AppError('folder/name-taken');
}

/**
 * Creates a folder in one learning language's library: at the top level, or inside `parentId`
 * (an active folder of the same library). Names must be unique among its siblings.
 */
export function createFolder(
  db: Db,
  name: string,
  now: Date = new Date(),
  language: LearningLanguage = 'ja',
  parentId: string | null = null,
): Folder {
  const cleaned = cleanName(name);
  return db.transaction((tx) => {
    if (parentId !== null) {
      const parent = findActiveFolder(tx, parentId);
      if (!parent || parent.language !== language) throw new AppError('folder/not-found');
      if (!canHoldSubfolders(folderDepth(tx, parentId))) throw new AppError('folder/too-deep');
    }
    assertNameFree(tx, parentId, language, cleaned);
    // A level never reordered (all 0) stays A–Z, so the new folder joins it by name. Once the
    // learner has set an order, a new folder goes to the end of it.
    const siblings = listActiveChildFolders(tx, parentId, language);
    const highest = Math.max(0, ...siblings.map((f) => f.sortOrder));
    const sortOrder = highest === 0 ? 0 : highest + 1;
    const id = newId();
    insertFolder(tx, {
      id,
      name: cleaned,
      language,
      parentId,
      sortOrder,
      createdAt: now,
      updatedAt: now,
    });
    return findActiveFolder(tx, id)!;
  });
}

export function getFolder(db: Db, id: string): Folder | null {
  return findActiveFolder(db, id) ?? null;
}

/** Renames a folder; its cards and their progress are untouched. */
export function renameFolder(db: Db, id: string, name: string, now: Date = new Date()): Folder {
  const cleaned = cleanName(name);
  return db.transaction((tx) => {
    const folder = findActiveFolder(tx, id);
    if (!folder) throw new AppError('folder/not-found');
    assertNameFree(tx, folder.parentId, folder.language, cleaned, id);
    renameActiveFolder(tx, id, cleaned, now);
    return findActiveFolder(tx, id)!;
  });
}

/**
 * Deletes a folder and every folder below it (soft delete). Their cards move to the Inbox
 * with their learning progress unchanged. All or nothing. Deleting twice is harmless.
 */
export function deleteFolder(db: Db, id: string, now: Date = new Date()): void {
  db.transaction((tx) => {
    const ids = activeSubtreeIds(tx, id);
    if (ids.length === 0) {
      if (!folderRowExists(tx, id)) throw new AppError('folder/not-found');
      return; // already deleted
    }
    moveCardsToInbox(tx, ids, now);
    softDeleteFolders(tx, ids, now);
  });
}

/** One language's folders as a tree, each with its card count including subfolders. */
export function getFolderTree(db: Db, language: LearningLanguage): FolderNode[] {
  return buildFolderTree(listActiveFolderRows(db, language), countCardsByFolder(db, language));
}

/** What deleting a folder affects: its cards (subfolders included) and how many subfolders. */
export function getDeleteImpact(db: Db, id: string): { cards: number; subfolders: number } {
  const ids = activeSubtreeIds(db, id);
  return {
    cards: countActiveCardsInFolders(db, ids),
    subfolders: Math.max(ids.length - 1, 0),
  };
}

/** The folder and every active folder below it (empty if it is gone). */
export function getSubtreeIds(db: Db, id: string): string[] {
  return activeSubtreeIds(db, id);
}

/**
 * Moves a folder to position `toIndex` among its siblings (0 = first), as the learner sees
 * them. Saves the whole order of that level, so it stays put. Out-of-range positions clamp
 * to the ends; an unknown or deleted folder changes nothing.
 */
export function moveFolderTo(db: Db, id: string, toIndex: number, now: Date = new Date()): void {
  db.transaction((tx) => {
    const folder = findActiveFolder(tx, id);
    if (!folder) throw new AppError('folder/not-found');
    const siblings = listActiveChildFolders(tx, folder.parentId, folder.language).sort(
      compareFolders,
    );
    const rest = siblings.filter((f) => f.id !== id);
    const at = Math.min(Math.max(Math.trunc(toIndex), 0), rest.length);
    const ordered = [...rest.slice(0, at), folder, ...rest.slice(at)];
    setFolderSortOrders(
      tx,
      ordered
        .map((f, sortOrder) => ({ id: f.id, sortOrder, was: f.sortOrder }))
        .filter((f) => f.sortOrder !== f.was),
      now,
    );
  });
}
