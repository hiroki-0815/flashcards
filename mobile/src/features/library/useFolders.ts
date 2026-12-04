import { useCallback } from 'react';

import { db } from '@/db/client';
import { useLiveRead } from '@/db/useLiveRead';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';

import { countInboxCards } from './folderRepository';
import {
  createFolder,
  deleteFolder,
  getDeleteImpact,
  getFolder,
  getFolderTree,
  moveFolderTo,
  renameFolder,
} from './folderService';
import type { FolderNode } from './folderTree';

/** The whole folder tree of the language being learned, with card counts; live. */
export function useFolderTree(): FolderNode[] {
  const language = useLearningLanguage();
  return useLiveRead(() => getFolderTree(db, language), ['cards', 'folders'], language);
}

/**
 * Inbox count and top-level folders (counts include their subfolders); live across card and
 * folder changes.
 */
export function useLibraryOverview() {
  const language = useLearningLanguage();
  return useLiveRead(
    () => ({ inboxCount: countInboxCards(db, language), folders: getFolderTree(db, language) }),
    ['cards', 'folders'],
    language,
  );
}

/** One folder, live (e.g. its name after a rename); null once deleted or unknown. */
export function useFolder(id: string) {
  return useLiveRead(() => getFolder(db, id), ['folders'], id);
}

export function useFolderActions() {
  const language = useLearningLanguage();
  return {
    /** Creates a folder (inside `parentId`, or at the top level) in the current library. */
    create: useCallback(
      (name: string, parentId: string | null = null) =>
        createFolder(db, name, new Date(), language, parentId),
      [language],
    ),
    rename: useCallback((id: string, name: string) => renameFolder(db, id, name, new Date()), []),
    remove: useCallback((id: string) => deleteFolder(db, id, new Date()), []),
    /** Moves a folder to a position among its siblings (0 = first). */
    moveTo: useCallback(
      (id: string, toIndex: number) => moveFolderTo(db, id, toIndex, new Date()),
      [],
    ),
    /** Cards and subfolders that deleting the folder would affect. */
    deleteImpact: useCallback((id: string) => getDeleteImpact(db, id), []),
    /** The folder right now (not live), or null. */
    get: useCallback((id: string) => getFolder(db, id), []),
  };
}
