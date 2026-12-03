import { router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';

import { showToast } from '@/lib/toast';

import { useFolderActions } from './useFolders';

type FolderRef = { id: string; name: string };

/**
 * The actions for one folder (Rename, Delete), shown as an iOS action list. Deleting asks
 * first and says how many cards will move to the Inbox. `onDeleted` runs after deletion.
 */
export function useFolderMenu(onDeleted?: () => void) {
  const { t } = useTranslation();
  const { remove, cardCount } = useFolderActions();

  const confirmDelete = useCallback(
    (folder: FolderRef) => {
      const count = cardCount(folder.id);
      Alert.alert(
        t('folders.deleteTitle', { name: folder.name }),
        count === 0 ? t('folders.deleteMessageEmpty') : t('folders.deleteMessage', { count }),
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
    [cardCount, onDeleted, remove, t],
  );

  return useCallback(
    (folder: FolderRef) => {
      Alert.alert(folder.name, undefined, [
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
