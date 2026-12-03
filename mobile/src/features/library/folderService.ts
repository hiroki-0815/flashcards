// Folder rules (core layer). Queries live in folderRepository.ts.
// 3.1: top-level folders. Deleting already handles subfolders (3.2) so no card can be stranded.
import { newId } from '@/db/ids';
import type { LearningLanguage } from '@/db/schema';
import type { Db, DbOrTx } from '@/db/types';
import { normalizeTerm } from '@/lib/text';
import { AppError } from '@/lib/errors';

import {
  activeSubtreeIds,
  findActiveFolder,
  folderRowExists,
  insertFolder,
  listActiveChildFolders,
  moveCardsToInbox,
  renameActiveFolder,
  softDeleteFolders,
  type Folder,
} from './folderRepository';

export type { Folder };

export const FOLDER_NAME_MAX_LENGTH = 50;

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
 * Creates a top-level folder in one learning language's library. Names must be unique among
 * that library's active top-level folders (each language's library is separate).
 */
export function createFolder(
  db: Db,
  name: string,
  now: Date = new Date(),
  language: LearningLanguage = 'ja',
): Folder {
  const cleaned = cleanName(name);
  return db.transaction((tx) => {
    assertNameFree(tx, null, language, cleaned);
    const id = newId();
    insertFolder(tx, {
      id,
      name: cleaned,
      language,
      parentId: null,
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
