import Ionicons from '@expo/vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import colors from '@/theme/colors';

import type { TodayStats } from '../statsService';

/** One number with its label underneath. */
function Stat({ testID, value, label }: { testID: string; value: string; label: string }) {
  return (
    <View testID={testID} accessible className="flex-1 items-center gap-0.5">
      <Text className="text-2xl font-bold text-ink">{value}</Text>
      <Text className="text-center text-sm text-inkMuted">{label}</Text>
    </View>
  );
}

/** The streak, cards studied today and words learned, at the top of Today. */
export function TodayStatsCard({ stats }: { stats: TodayStats }) {
  const { t } = useTranslation();
  const { streak, studiedToday } = stats;
  return (
    <View className="gap-4 rounded-2xl bg-surface p-4">
      <View testID="streak" accessible className="flex-row items-center justify-center gap-2">
        <Ionicons name="flame" size={24} color={streak > 0 ? colors.danger : colors.subtle} />
        <Text className="text-lg font-semibold text-ink">
          {streak > 0 ? t('today.streak', { count: streak }) : t('today.noStreak')}
        </Text>
      </View>
      {streak > 0 && !studiedToday ? (
        <Text className="-mt-2 text-center text-sm text-inkMuted">{t('today.keepStreak')}</Text>
      ) : null}
      <View className="flex-row">
        <Stat
          testID="studied-today"
          value={String(stats.cardsStudiedToday)}
          label={t('today.studiedToday')}
        />
        <Stat
          testID="learned"
          value={`${stats.learned} / ${stats.total}`}
          label={t('today.learned')}
        />
      </View>
    </View>
  );
}
