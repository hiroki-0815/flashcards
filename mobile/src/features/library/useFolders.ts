import { useCallback } from 'react';

import { db } from '@/db/client';
import { useLiveRead } from '@/db/useLiveRead';

import {
  countActiveCardsInFolder,
  countInboxCards,
  listRootFolderSummaries,
} from './folderRepository';
import { createFolder, deleteFolder, getFolder, renameFolder } from './folderService';

/** Inbox count and top-level folders with card counts; live across card and folder changes. */
export function useLibraryOverview() {
  return useLiveRead(
    () => ({ inboxCount: countInboxCards(db), folders: listRootFolderSummaries(db) }),
    ['cards', 'folders'],
  );
}

/** One folder, live (e.g. its name after a rename); null once deleted or unknown. */
export function useFolder(id: string) {
  return useLiveRead(() => getFolder(db, id), ['folders'], id);
}

export function useFolderActions() {
  return {
    create: useCallback((name: string) => createFolder(db, name, new Date()), []),
    rename: useCallback((id: string, name: string) => renameFolder(db, id, name, new Date()), []),
    remove: useCallback((id: string) => deleteFolder(db, id, new Date()), []),
    cardCount: useCallback((id: string) => countActiveCardsInFolder(db, id), []),
    /** The folder right now (not live), or null. */
    get: useCallback((id: string) => getFolder(db, id), []),
  };
}
