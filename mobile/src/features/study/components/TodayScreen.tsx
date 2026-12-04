import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { AddCardButton } from '@/features/cards/components/AddCardButton';
import { useLibraryOverview } from '@/features/library/useFolders';
import colors from '@/theme/colors';

import { openStudy } from '../studyLinks';
import { useLibraryCardCount, useTodayStats } from '../useStudyCards';
import { ResumeBanner } from './ResumeBanner';
import { SessionLengthPicker } from './SessionLengthPicker';
import { TodayStatsCard } from './TodayStatsCard';

type FolderRowProps = {
  icon: ComponentProps<typeof Ionicons>['name'];
  name: string;
  /** All cards in the place: stays the same while studying. */
  count: number;
  onPress: () => void;
};

/**
 * One place to study, with its number of cards (only places with cards are listed). One with
 * nothing due opens to "All done" with extra practice.
 */
function StudyPlaceRow({ icon, name, count, onPress }: FolderRowProps) {
  const { t } = useTranslation();
  return (
    <Pressable
      testID="study-place"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('today.studyPlace', { name })}
      accessibilityHint={t('library.cardCount', { count })}
      className="flex-row items-center gap-3 px-4 py-3.5 active:bg-field"
    >
      <Ionicons name={icon} size={22} color={colors.inkMuted} />
      <Text className="flex-1 text-lg text-ink" numberOfLines={1}>
        {name}
      </Text>
      <Text className="text-base text-inkMuted">{count}</Text>
      <Ionicons name="play-circle" size={26} color={colors.ink} />
    </Pressable>
  );
}

/** The Today tab: the streak and progress, what is due today, everywhere or per folder. */
export function TodayScreen() {
  const { t } = useTranslation();
  const count = useLibraryCardCount();
  const stats = useTodayStats();
  const dueCount = stats.reviewsDue + stats.newDue;
  const { inboxCount, folders } = useLibraryOverview();
  // Only places with cards: an empty folder has nothing to study.
  const places = [
    { id: null, name: t('library.inboxTitle'), count: inboxCount },
    ...folders.map((f) => ({ id: f.id, name: f.name, count: f.cardCount })),
  ].filter((place) => place.count > 0);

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

      <ResumeBanner />

      <TodayStatsCard stats={stats} />

      <View className="gap-3">
        <SessionLengthPicker />
        {dueCount > 0 ? (
          <>
            <View className="items-center gap-0.5">
              <Text className="text-center text-lg text-inkMuted">
                {t('today.dueCount', { count: dueCount })}
              </Text>
              <Text testID="due-breakdown" className="text-center text-sm text-subtle">
                {t('today.dueBreakdown', { reviews: stats.reviewsDue, fresh: stats.newDue })}
              </Text>
            </View>
            <Pressable
              onPress={() => openStudy()}
              accessibilityRole="button"
              className="items-center rounded-2xl bg-ink py-5 active:opacity-80"
            >
              <Text className="text-lg font-semibold text-surface">{t('today.startStudying')}</Text>
            </Pressable>
          </>
        ) : (
          <Text className="text-center text-lg text-inkMuted">{t('today.allDone')}</Text>
        )}
        {/* Always available: going through cards again, any number of times a day. */}
        <Pressable
          onPress={() => openStudy(undefined, 'all')}
          accessibilityRole="button"
          className="items-center rounded-2xl border border-line bg-surface py-5 active:opacity-80"
        >
          <Text className="text-lg font-semibold text-ink">{t('study.practiceAll')}</Text>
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
          {places.map((place, i) => (
            <View key={place.id ?? 'inbox'}>
              {i > 0 ? <View className="ml-12 h-px bg-line" /> : null}
              <StudyPlaceRow
                icon={place.id === null ? 'file-tray-outline' : 'folder-outline'}
                name={place.name}
                count={place.count}
                onPress={() => openStudy(place.id)}
              />
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}
