import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import colors from '@/theme/colors';

import { isAdaptive } from '../goalService';
import { useGoalActions, useGoalProgress } from '../useGoals';
import { FinalCheckSection } from './FinalCheckSection';
import { useFormatDay } from './useFormatDay';
import { usePlaceName } from './usePlaceName';

/** The goal's details: today's share, the schedule, and changing, pausing or ending it. */
const openGoalDetails = () => router.push('/goal-details');
/** A new goal is made with the Study Coach. */
const openCoach = () => router.push('/coach');

/** A thin bar for "learned of total". */
function LearnedBar({ learned, total }: { learned: number; total: number }) {
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: Math.max(total, 1), now: learned }}
      className="h-2 overflow-hidden rounded-full bg-field"
    >
      {/* Width from data: Tailwind has no class for an arbitrary percentage. */}
      <View
        className="h-full rounded-full bg-ink"
        style={{ width: `${total ? (100 * learned) / total : 0}%` }}
      />
    </View>
  );
}

/**
 * The goal on Today (unified study), kept simple: what, by when, words learned and whether
 * it's on track. Today's numbers are in the daily study above; the details (new words and
 * reviews, the schedule) are on the goal's screen. Without a goal: a card to set one.
 * `learned`/`total`: the whole library's words, shown when there is no goal.
 */
export function GoalCard({ learned, total }: { learned: number; total: number }) {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const progress = useGoalProgress();
  const { end, resume } = useGoalActions();
  const place = usePlaceName(progress);

  if (!progress) {
    return (
      <Pressable
        testID="set-goal"
        onPress={openCoach}
        accessibilityRole="button"
        accessibilityHint={t('goals.setGoalHint')}
        className="gap-3 rounded-2xl bg-surface p-4 active:opacity-70"
      >
        <View className="flex-row items-center gap-3">
          <Ionicons name="flag-outline" size={22} color={colors.inkMuted} />
          <View className="flex-1">
            <Text className="text-base font-semibold text-ink">{t('goals.setGoal')}</Text>
            <Text className="text-sm text-inkMuted">{t('goals.setGoalHint')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
        </View>
        {total > 0 ? (
          <View className="gap-1.5">
            <LearnedBar learned={learned} total={total} />
            <Text testID="library-learned" className="text-sm text-inkMuted">
              {t('goals.learnedOf', { learned, total })}
            </Text>
          </View>
        ) : null}
      </Pressable>
    );
  }

  const { goal, placesGone, counts, plan } = progress;
  // Adaptive: no deadline or on-track status; the estimate and how many words are started.
  const adaptive = isAdaptive(goal);
  const paused = goal.status === 'paused';
  const ended = plan.status === 'ended';
  const behind = !paused && !placesGone && plan.status === 'behind';
  const statusText = placesGone
    ? t('goals.placesGone')
    : paused
      ? t('goals.paused')
      : ended
        ? t('goals.result', { learned: counts.established, total: counts.total })
        : adaptive
          ? plan.status === 'all-started'
            ? t('goals.adaptiveAllStarted')
            : t('goals.startedOf', {
                started: counts.total - counts.notStarted,
                total: counts.total,
              })
          : plan.status === 'all-started' && goal.deadline
            ? t('goals.allStarted', { date: formatDay(goal.deadline) })
            : behind
              ? t('goals.behindShort')
              : t('goals.onTrack');
  // Only what can't wait for the goal's screen: a deleted place, a pause, an ended goal.
  const action = placesGone
    ? { label: t('goals.end'), onPress: end }
    : paused
      ? { label: t('goals.resume'), onPress: resume }
      : ended
        ? { label: t('goals.newGoal'), onPress: openCoach }
        : null;

  return (
    <View testID="goal-card" className="gap-3 rounded-2xl bg-surface p-4">
      <Pressable
        onPress={openGoalDetails}
        accessibilityRole="button"
        accessibilityHint={t('goals.detailsHint')}
        className="gap-3 active:opacity-60"
      >
        <View className="flex-row items-center gap-2">
          <Ionicons name="flag-outline" size={20} color={colors.inkMuted} />
          <Text className="flex-1 text-base font-semibold text-inkMuted">
            {t('goals.yourGoal')}
          </Text>
          <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
        </View>
        <View className="gap-0.5">
          <Text testID="goal-place" className="text-xl font-semibold text-ink" numberOfLines={1}>
            {placesGone ? t('goals.newTitle') : place}
          </Text>
          {goal.words && !placesGone ? (
            <Text testID="goal-words" className="text-base text-inkMuted">
              {t('goals.wordsOf', { count: counts.total, total: progress.wordsInPlaces })}
            </Text>
          ) : null}
          <Text testID="goal-date" className="text-base text-inkMuted">
            {goal.deadline
              ? t('goals.deadline', { date: formatDay(goal.deadline) })
              : goal.estimatedFinish
                ? t('goals.estimate', { date: formatDay(goal.estimatedFinish) })
                : t('goals.estimateLater')}
          </Text>
        </View>
        <View className="gap-1.5">
          <LearnedBar learned={counts.established} total={counts.total} />
          <View className="flex-row items-start justify-between gap-3">
            <Text testID="goal-learned" className="text-sm text-inkMuted">
              {t('goals.learnedOf', { learned: counts.established, total: counts.total })}
            </Text>
            <Text
              testID="goal-status"
              className={`shrink text-right text-sm ${behind ? 'text-danger' : 'text-inkMuted'}`}
            >
              {statusText}
            </Text>
          </View>
        </View>
      </Pressable>

      <FinalCheckSection progress={progress} />

      {action ? (
        <Pressable
          onPress={action.onPress}
          accessibilityRole="button"
          className="items-center rounded-xl bg-field py-3 active:opacity-70"
        >
          <Text className="text-base font-semibold text-ink">{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
