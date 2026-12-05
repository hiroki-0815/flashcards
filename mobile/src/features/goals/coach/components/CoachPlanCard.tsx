// The plan, shown in the conversation: what, by when, how long a day, the workload (new cards
// and reviews, from the planning engine), a compact daily schedule, "Why this plan works", the
// final-check switch and the one button that saves. Tap a row to change that answer.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Switch, Text, View } from 'react-native';

import colors from '@/theme/colors';

import { useFormatDay } from '../../components/useFormatDay';
import type { DayForecast } from '../../workload';
import type { CoachPlan } from '../coachEngine';
import type { CoachAnswers, CoachSlot } from '../coachState';
import { ActionButton } from './CoachOptions';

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

function ScheduleChart({ plan }: { plan: CoachPlan }) {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const { days } = plan.preview;
  const bars = barsOf(days, plan.preview.overdue.minutes);
  const max = Math.max(1, ...bars.map((b) => b.minutes));
  return (
    <View testID="coach-schedule" className="gap-2">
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
        <Text className="text-xs text-inkMuted">{formatDay(days[0].day)}</Text>
        <Text className="text-xs text-inkMuted">{formatDay(days[days.length - 1].day)}</Text>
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

function Row({
  icon,
  text,
  onPress,
  testID,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  text: string;
  onPress?: () => void;
  testID?: string;
}) {
  const { t } = useTranslation();
  const content = (
    <>
      <Ionicons name={icon} size={18} color={colors.inkMuted} />
      <Text testID={testID} className="flex-1 text-base text-ink">
        {text}
      </Text>
      {onPress ? <Ionicons name="pencil-outline" size={14} color={colors.subtle} /> : null}
    </>
  );
  return onPress ? (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityHint={t('coach.answerHint')}
      className="flex-row items-center gap-3 py-1.5 active:opacity-60"
    >
      {content}
    </Pressable>
  ) : (
    <View className="flex-row items-center gap-3 py-1.5">{content}</View>
  );
}

export function CoachPlanCard({
  plan,
  answers,
  placeName,
  active,
  onEdit,
  onFinalCheck,
  onConfirm,
}: {
  plan: CoachPlan;
  answers: CoachAnswers;
  placeName: string;
  /** False once saved: nothing can be changed any more. */
  active: boolean;
  onEdit: (slot: CoachSlot) => void;
  onFinalCheck: (on: boolean) => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const [why, setWhy] = useState(false);
  const { preview } = plan;
  const edit = (slot: CoachSlot) => (active ? () => onEdit(slot) : undefined);
  const times = answers.reminderTimes ?? [];

  return (
    <View testID="coach-plan" className="gap-3 rounded-2xl border border-line bg-surface p-4">
      <Text accessibilityRole="header" className="text-lg font-semibold text-ink">
        {t('coach.planTitle')}
      </Text>
      <View>
        <Row icon="folder-outline" text={placeName} onPress={edit('places')} testID="plan-places" />
        <Row
          icon="calendar-outline"
          text={t('coach.planDeadline', { date: formatDay(answers.deadline!), count: plan.days })}
          onPress={edit('deadline')}
          testID="plan-deadline"
        />
        <Row
          icon="time-outline"
          text={
            answers.minutes == null
              ? t('coach.planNoLimit')
              : t('coach.planMinutes', { minutes: answers.minutes })
          }
          onPress={edit('minutes')}
          testID="plan-minutes"
        />
        <Row
          icon="add-circle-outline"
          text={
            plan.totalNew > 0
              ? t('coach.planNew', { count: preview.dailyNew, total: plan.totalNew })
              : t('coach.planNoNew')
          }
          testID="plan-new"
        />
        <Row
          icon="repeat-outline"
          text={t('coach.planReviews', { count: plan.totalReviews })}
          testID="plan-reviews"
        />
        <Row
          icon="bar-chart-outline"
          text={t('coach.planBusiest', { minutes: preview.busiestMinutes })}
          testID="plan-busiest"
        />
        {preview.overdue.reviews > 0 ? (
          <Row
            icon="alert-circle-outline"
            text={t('coach.planOverdue', {
              count: preview.overdue.reviews,
              minutes: preview.overdue.minutes,
            })}
            testID="plan-overdue"
          />
        ) : null}
        {plan.reviewOnlyDays > 0 ? (
          <Row
            icon="checkmark-done-outline"
            text={t('coach.planReviewOnly', { count: plan.reviewOnlyDays })}
            testID="plan-review-only"
          />
        ) : null}
        <Row
          icon="notifications-outline"
          text={
            times.length > 0
              ? t('coach.planReminders', { times: times.join(t('coach.listSeparator')) })
              : t('coach.planNoReminders')
          }
          onPress={edit('reminders')}
          testID="plan-reminders"
        />
      </View>

      <ScheduleChart plan={plan} />

      <View className="flex-row items-center gap-3 border-t border-line pt-3">
        <View className="flex-1">
          <Text className="text-base text-ink">{t('goals.finalCheckLabel')}</Text>
          <Text className="text-sm text-inkMuted">{t('goals.finalCheckHint')}</Text>
        </View>
        <Switch
          value={answers.finalCheck}
          onValueChange={onFinalCheck}
          disabled={!active}
          accessibilityLabel={t('goals.finalCheckLabel')}
        />
      </View>

      <Pressable
        onPress={() => setWhy(!why)}
        accessibilityRole="button"
        accessibilityLabel={t('coach.whyTitle')}
        accessibilityState={{ expanded: why }}
        className="flex-row items-center gap-2 border-t border-line pt-3 active:opacity-60"
      >
        <Ionicons name="bulb-outline" size={18} color={colors.inkMuted} />
        <Text className="flex-1 text-base font-semibold text-ink">{t('coach.whyTitle')}</Text>
        <Ionicons name={why ? 'chevron-up' : 'chevron-down'} size={18} color={colors.subtle} />
      </Pressable>
      {why ? (
        <View testID="coach-why" className="gap-2">
          {(['whySpaced', 'whyRecall', 'whyAdaptive', 'whyPlan', 'whyHonest'] as const).map(
            (key) => (
              <Text key={key} className="text-sm leading-5 text-ink">
                {t(`coach.${key}`)}
              </Text>
            ),
          )}
        </View>
      ) : null}

      {active ? (
        <ActionButton
          primary
          label={t('coach.startPlan')}
          onPress={onConfirm}
          testID="coach-confirm"
        />
      ) : null}
    </View>
  );
}
