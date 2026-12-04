import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FlatList, Text, View } from 'react-native';

import type { FolderNode } from '../folderTree';
import { useFolderMenu } from '../useFolderMenu';
import { useLibraryOverview } from '../useFolders';
import { FolderRow } from './FolderRow';

/** The Library tab: the Inbox first (always), then top-level folders by name (counts include
 * their subfolders). */
export function LibraryList() {
  const { t } = useTranslation();
  const { inboxCount, folders } = useLibraryOverview();
  const openMenu = useFolderMenu();

  return (
    <FlatList<FolderNode>
      testID="library-list"
      className="flex-1 bg-surface"
      // The iOS header is translucent; let it push the list below it.
      contentInsetAdjustmentBehavior="automatic"
      data={folders}
      keyExtractor={(folder) => folder.id}
      ListHeaderComponent={
        <FolderRow
          icon="file-tray-outline"
          name={t('library.inboxTitle')}
          count={inboxCount}
          onPress={() => router.push('/inbox')}
        />
      }
      renderItem={({ item }) => (
        <FolderRow
          icon="folder-outline"
          name={item.name}
          count={item.cardCount}
          onPress={() => router.push({ pathname: '/folder/[id]', params: { id: item.id } })}
          onLongPress={() => openMenu(item)}
        />
      )}
      ItemSeparatorComponent={() => <View className="ml-14 h-px bg-line" />}
      ListFooterComponent={
        folders.length === 0 ? (
          <Text className="px-5 pt-4 text-center text-base text-inkMuted">
            {t('library.foldersHint')}
          </Text>
        ) : undefined
      }
    />
  );
}
