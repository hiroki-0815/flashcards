import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import ReorderableList, { type ReorderableListReorderEvent } from 'react-native-reorderable-list';

import type { FolderNode } from '../folderTree';
import { useFolderMenu } from '../useFolderMenu';
import { useFolderActions, useLibraryOverview } from '../useFolders';
import { DraggableFolderRow } from './DraggableFolderRow';
import { FolderRow } from './FolderRow';

/**
 * The Library tab: the Inbox first (always), then top-level folders in the learner's order
 * (counts include their subfolders). Long-press a folder's ≡ to drag it to a new place.
 */
export function LibraryList() {
  const { t } = useTranslation();
  const { inboxCount, folders } = useLibraryOverview();
  const openMenu = useFolderMenu();
  const { moveTo } = useFolderActions();

  const handleReorder = ({ from, to }: ReorderableListReorderEvent) => {
    const folder = folders[from];
    if (folder && from !== to) moveTo(folder.id, to);
  };

  return (
    // The list is a third-party component (no className support): style it through a View.
    <View className="flex-1 bg-surface">
      <ReorderableList<FolderNode>
        testID="library-list"
        // The iOS header is translucent; let it push the list below it.
        contentInsetAdjustmentBehavior="automatic"
        data={folders}
        keyExtractor={(folder) => folder.id}
        onReorder={handleReorder}
        ListHeaderComponent={
          <View className="border-b border-line">
            <FolderRow
              icon="file-tray-outline"
              name={t('library.inboxTitle')}
              count={inboxCount}
              onPress={() => router.push('/inbox')}
            />
          </View>
        }
        renderItem={({ item, index }) => (
          <View className="border-b border-line bg-surface">
            <DraggableFolderRow
              folder={item}
              index={index}
              count={folders.length}
              onMove={moveTo}
              onOpenMenu={() => openMenu(item)}
            />
          </View>
        )}
        ListFooterComponent={
          folders.length === 0 ? (
            <Text className="px-5 pt-4 text-center text-base text-inkMuted">
              {t('library.foldersHint')}
            </Text>
          ) : undefined
        }
      />
    </View>
  );
}
