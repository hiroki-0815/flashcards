import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { daysBetween } from '../goalPlan';
import type { DayForecast } from '../workload';
import { useFormatDay } from './useFormatDay';

/** Up to this many days, one bar a day; longer plans show one bar a week. */
const MAX_DAILY_BARS = 31;
/** The tallest bar, in points. */
const CHART_HEIGHT = 64;

type Bar = { key: string; minutes: number; hasNew: boolean };

function barsOf(days: DayForecast[], overdueMinutes: number): Bar[] {
  // Today's bar includes the overdue catch-up: it is studied today.
  const daily = days.map((d, i) => ({
    key: d.day,
    minutes: d.minutes + (i === 0 ? overdueMinutes : 0),
    hasNew: d.newCards > 0,
  }));
  if (daily.length <= MAX_DAILY_BARS) return daily;
  const weeks: Bar[] = [];
  for (let i = 0; i < daily.length; i += 7) {
    const week = daily.slice(i, i + 7);
    weeks.push({
      key: week[0].key,
      minutes: Math.max(...week.map((d) => d.minutes)),
      hasNew: week.some((d) => d.hasNew),
    });
  }
  return weeks;
}

/**
 * The goal's schedule from today to the deadline: one bar a day (a week for long plans), its
 * height the minutes, dark on days with new words. Used by the Study Coach and the goal screen.
 */
export function ScheduleChart({
  days,
  overdueMinutes,
  testID,
}: {
  days: DayForecast[];
  overdueMinutes: number;
  testID?: string;
}) {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  // Ends a year or more apart get their years (else 「12月10日」 and 「12月9日」 look a day apart).
  const yearApart = days.length > 1 && daysBetween(days[0].day, days[days.length - 1].day) >= 365;
  if (days.length === 0) return null;
  const bars = barsOf(days, overdueMinutes);
  const max = Math.max(1, ...bars.map((b) => b.minutes));
  return (
    <View testID={testID} className="gap-2">
      <Text className="text-sm font-semibold text-inkMuted">{t('coach.scheduleTitle')}</Text>
      <View
        className="flex-row items-end gap-0.5"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {bars.map((bar) => (
          <View
            key={bar.key}
            testID="schedule-bar"
            className={`flex-1 rounded-sm ${bar.hasNew ? 'bg-ink' : 'bg-subtle'}`}
            // A height in points from the data: Tailwind classes can't express it.
            style={{ height: Math.max(3, Math.round((bar.minutes / max) * CHART_HEIGHT)) }}
          />
        ))}
      </View>
      <View className="flex-row justify-between">
        <Text testID="chart-start" className="text-xs text-inkMuted">
          {formatDay(days[0].day, yearApart)}
        </Text>
        <Text testID="chart-end" className="text-xs text-inkMuted">
          {formatDay(days[days.length - 1].day, yearApart)}
        </Text>
      </View>
      <View className="flex-row flex-wrap items-center gap-x-4 gap-y-1">
        <View className="flex-row items-center gap-1.5">
          <View className="h-2.5 w-2.5 rounded-sm bg-ink" />
          <Text className="text-xs text-inkMuted">{t('coach.scheduleNew')}</Text>
        </View>
        <View className="flex-row items-center gap-1.5">
          <View className="h-2.5 w-2.5 rounded-sm bg-subtle" />
          <Text className="text-xs text-inkMuted">{t('coach.scheduleReview')}</Text>
        </View>
        {days.length > MAX_DAILY_BARS ? (
          <Text className="text-xs text-inkMuted">{t('coach.scheduleWeeks')}</Text>
        ) : null}
      </View>
    </View>
  );
}
