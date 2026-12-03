import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { AddCardButton } from '@/features/cards/components/AddCardButton';
import { useLibraryOverview } from '@/features/library/useFolders';
import colors from '@/theme/colors';

import { openStudy } from '../studyLinks';
import { useLibraryCardCount } from '../useStudyCards';

type FolderRowProps = {
  icon: ComponentProps<typeof Ionicons>['name'];
  name: string;
  count: number;
  onPress: () => void;
};

/** One place to study. A place without cards is shown but can't be started. */
function StudyPlaceRow({ icon, name, count, onPress }: FolderRowProps) {
  const { t } = useTranslation();
  const empty = count === 0;
  return (
    <Pressable
      testID="study-place"
      onPress={onPress}
      disabled={empty}
      accessibilityRole="button"
      accessibilityLabel={t('today.studyPlace', { name })}
      accessibilityHint={t('library.cardCount', { count })}
      className={`flex-row items-center gap-3 px-4 py-3.5 active:bg-field ${empty ? 'opacity-40' : ''}`}
    >
      <Ionicons name={icon} size={22} color={colors.inkMuted} />
      <Text className="flex-1 text-lg text-ink" numberOfLines={1}>
        {name}
      </Text>
      <Text className="text-base text-inkMuted">{count}</Text>
      <Ionicons name="play-circle" size={26} color={empty ? colors.subtle : colors.ink} />
    </Pressable>
  );
}

/** The Today tab: study everything, or one folder. (4.7 adds due counts and a streak.) */
export function TodayScreen() {
  const { t } = useTranslation();
  const count = useLibraryCardCount();
  const { inboxCount, folders } = useLibraryOverview();

  if (count === 0) {
    return (
      <View className="flex-1 justify-center gap-8 bg-surface p-6">
        <Text className="text-center text-base text-subtle">{t('today.tagline')}</Text>
        <View className="items-center gap-4">
          <Text className="text-center text-lg text-inkMuted">{t('today.empty')}</Text>
          <AddCardButton folderId={null} />
        </View>
      </View>
    );
  }

  return (
    <ScrollView
      className="flex-1 bg-field"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="gap-6 p-4"
    >
      <Text className="pt-2 text-center text-base text-subtle">{t('today.tagline')}</Text>

      <View className="gap-3">
        <Text className="text-center text-lg text-inkMuted">{t('today.cardCount', { count })}</Text>
        <Pressable
          onPress={() => openStudy()}
          accessibilityRole="button"
          className="items-center rounded-2xl bg-ink py-5 active:opacity-80"
        >
          <Text className="text-lg font-semibold text-surface">{t('today.startStudying')}</Text>
        </Pressable>
      </View>

      <View className="gap-2">
        <Text
          accessibilityRole="header"
          className="px-1 text-sm font-semibold uppercase text-inkMuted"
        >
          {t('today.byFolder')}
        </Text>
        <View className="overflow-hidden rounded-xl bg-surface">
          <StudyPlaceRow
            icon="file-tray-outline"
            name={t('library.inboxTitle')}
            count={inboxCount}
            onPress={() => openStudy(null)}
          />
          {folders.map((folder) => (
            <View key={folder.id}>
              <View className="ml-12 h-px bg-line" />
              <StudyPlaceRow
                icon="folder-outline"
                name={folder.name}
                count={folder.cardCount}
                onPress={() => openStudy(folder.id)}
              />
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}
