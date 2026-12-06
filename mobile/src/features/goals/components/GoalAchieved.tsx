import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { achievementFeedback } from '@/lib/haptics';
import colors from '@/theme/colors';

/**
 * A goal achieved (every word's memory established): shown on Today in place of the goal card
 * until the learner closes it or sets the next goal. Felt as well as seen (a success tap).
 */
export function GoalAchieved({
  words,
  onNext,
  onClose,
}: {
  words: number;
  onNext: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  useEffect(() => achievementFeedback(), []);

  return (
    <View testID="goal-achieved" className="items-center gap-3 rounded-2xl bg-surface px-5 py-6">
      <View className="h-16 w-16 items-center justify-center rounded-full bg-field">
        <Ionicons name="trophy" size={34} color={colors.ink} />
      </View>
      <Text accessibilityRole="header" className="text-2xl font-bold text-ink">
        {t('goals.celebrateTitle')}
      </Text>
      <Text className="text-center text-base leading-6 text-inkMuted">
        {t('goals.celebrateBody', { count: words })}
      </Text>
      <Pressable
        onPress={onNext}
        accessibilityRole="button"
        className="mt-1 w-full items-center rounded-xl bg-field py-3 active:opacity-70"
      >
        <Text className="text-base font-semibold text-ink">{t('goals.celebrateNext')}</Text>
      </Pressable>
      <Pressable
        onPress={onClose}
        accessibilityRole="button"
        hitSlop={8}
        className="active:opacity-60"
      >
        <Text className="text-base text-inkMuted">{t('goals.celebrateClose')}</Text>
      </Pressable>
    </View>
  );
}
