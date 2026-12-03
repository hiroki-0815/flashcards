import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { AddCardButton } from '@/features/cards/components/AddCardButton';

import { openStudy } from '../studyLinks';
import { useLibraryCardCount } from '../useStudyCards';

/** The Today tab: start studying. (4.7 adds due counts, a streak and progress.) */
export function TodayScreen() {
  const { t } = useTranslation();
  const count = useLibraryCardCount();

  return (
    <View className="flex-1 justify-center gap-8 bg-surface p-6">
      <Text className="text-center text-base text-subtle">{t('today.tagline')}</Text>
      {count > 0 ? (
        <View className="gap-3">
          <Text className="text-center text-lg text-inkMuted">
            {t('today.cardCount', { count })}
          </Text>
          <Pressable
            onPress={() => openStudy()}
            accessibilityRole="button"
            className="items-center rounded-2xl bg-ink py-5 active:opacity-80"
          >
            <Text className="text-lg font-semibold text-surface">{t('today.startStudying')}</Text>
          </Pressable>
        </View>
      ) : (
        <View className="items-center gap-4">
          <Text className="text-center text-lg text-inkMuted">{t('today.empty')}</Text>
          <AddCardButton folderId={null} />
        </View>
      )}
    </View>
  );
}
