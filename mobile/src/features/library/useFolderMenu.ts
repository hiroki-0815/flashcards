import { router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';

import { showToast } from '@/lib/toast';

import { useFolderActions } from './useFolders';

/** `canAddSubfolder`: false at the deepest level (default true: top-level folders). */
type FolderRef = { id: string; name: string; canAddSubfolder?: boolean };

/**
 * The actions for one folder (Rename, Delete), shown as an iOS action list. Deleting asks
 * first and says how many cards will move to the Inbox. `onDeleted` runs after deletion.
 */
export function useFolderMenu(onDeleted?: () => void) {
  const { t } = useTranslation();
  const { remove, deleteImpact } = useFolderActions();

  const confirmDelete = useCallback(
    (folder: FolderRef) => {
      const { cards: count, subfolders } = deleteImpact(folder.id);
      const cardsLine =
        count === 0 ? t('folders.deleteMessageEmpty') : t('folders.deleteMessage', { count });
      Alert.alert(
        t('folders.deleteTitle', { name: folder.name }),
        subfolders === 0
          ? cardsLine
          : `${t('folders.deleteSubfolders', { count: subfolders })}\n${cardsLine}`,
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('common.delete'),
            style: 'destructive',
            onPress: () => {
              remove(folder.id);
              showToast(t('folders.deleted', { name: folder.name }));
              onDeleted?.();
            },
          },
        ],
      );
    },
    [deleteImpact, onDeleted, remove, t],
  );

  return useCallback(
    (folder: FolderRef) => {
      const addInside =
        folder.canAddSubfolder === false
          ? []
          : [
              {
                text: t('folders.newSubfolder'),
                onPress: () =>
                  router.push({ pathname: '/folder/new', params: { parentId: folder.id } }),
              },
            ];
      Alert.alert(folder.name, undefined, [
        ...addInside,
        {
          text: t('folders.rename'),
          onPress: () =>
            router.push({ pathname: '/folder/[id]/rename', params: { id: folder.id } }),
        },
        { text: t('folders.delete'), style: 'destructive', onPress: () => confirmDelete(folder) },
        { text: t('common.cancel'), style: 'cancel' },
      ]);
    },
    [confirmDelete, t],
  );
}
