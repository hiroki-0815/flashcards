import { router } from 'expo-router';
import { useCallback } from 'react';

import { requestFolderPick, type FolderPickResult } from './folderPick';

/**
 * Opens the folder picker screen and resolves with the choice: a folder id, null for the
 * Inbox, or undefined if the user cancelled. `selectedId` is the current place (null = Inbox).
 */
export function usePickFolder() {
  return useCallback((title: string, selectedId: string | null): Promise<FolderPickResult> => {
    const answer = requestFolderPick();
    router.push({ pathname: '/folder/pick', params: { selected: selectedId ?? '', title } });
    return answer;
  }, []);
}
