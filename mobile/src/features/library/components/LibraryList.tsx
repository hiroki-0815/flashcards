import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, Text, View } from 'react-native';

import colors from '@/theme/colors';

import type { FolderSummary } from '../folderRepository';
import { useFolderMenu } from '../useFolderMenu';
import { useLibraryOverview } from '../useFolders';

type RowProps = {
  icon: ComponentProps<typeof Ionicons>['name'];
  name: string;
  count: number;
  onPress: () => void;
  onLongPress?: () => void;
};

function LibraryRow({ icon, name, count, onPress, onLongPress }: RowProps) {
  return (
    <Pressable
      testID="library-row"
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      className="flex-row items-center gap-3 px-5 py-3.5 active:bg-field"
    >
      <Ionicons name={icon} size={22} color={colors.inkMuted} />
      <Text testID="library-row-name" className="flex-1 text-lg text-ink" numberOfLines={1}>
        {name}
      </Text>
      <Text testID="library-row-count" className="text-base text-inkMuted">
        {count}
      </Text>
      <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
    </Pressable>
  );
}

/** The Library tab: the Inbox first (always), then top-level folders by name. */
export function LibraryList() {
  const { t } = useTranslation();
  const { inboxCount, folders } = useLibraryOverview();
  const openMenu = useFolderMenu();

  return (
    <FlatList<FolderSummary>
      className="flex-1 bg-surface"
      // The iOS header is translucent; let it push the list below it.
      contentInsetAdjustmentBehavior="automatic"
      data={folders}
      keyExtractor={(folder) => folder.id}
      ListHeaderComponent={
        <LibraryRow
          icon="file-tray-outline"
          name={t('library.inboxTitle')}
          count={inboxCount}
          onPress={() => router.push('/inbox')}
        />
      }
      renderItem={({ item }) => (
        <LibraryRow
          icon="folder-outline"
          name={item.name}
          count={item.cardCount}
          onPress={() => router.push({ pathname: '/folder/[id]', params: { id: item.id } })}
          onLongPress={() => openMenu(item)}
        />
      )}
      ItemSeparatorComponent={() => <View className="ml-14 h-px bg-line" />}
      ListFooterComponent={
        <View>
          <View className="ml-14 h-px bg-line" />
          <Pressable
            onPress={() => router.push('/folder/new')}
            accessibilityRole="button"
            accessibilityLabel={t('library.newFolder')}
            className="flex-row items-center gap-3 px-5 py-3.5 active:bg-field"
          >
            <Ionicons name="add-circle" size={22} color={colors.ink} />
            <Text className="text-lg font-medium text-ink">{t('library.newFolder')}</Text>
          </Pressable>
          {folders.length === 0 ? (
            <Text className="px-5 pt-4 text-center text-base text-inkMuted">
              {t('library.foldersHint')}
            </Text>
          ) : null}
        </View>
      }
    />
  );
}
