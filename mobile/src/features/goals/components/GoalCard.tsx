import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { openStudy } from '@/features/study/studyLinks';
import colors from '@/theme/colors';

import { useGoalProgress } from '../useGoals';
import { useFormatDay } from './useFormatDay';

const openGoalForm = () => router.push('/goal');

/**
 * The study goal on Today: today's new cards against the plan, overall progress, and a button
 * to study the goal's cards. Without a goal, a small row to set one.
 */
export function GoalCard() {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const progress = useGoalProgress();

  if (!progress) {
    return (
      <Pressable
        testID="set-goal"
        onPress={openGoalForm}
        accessibilityRole="button"
        accessibilityHint={t('goals.setGoalHint')}
        className="flex-row items-center gap-3 rounded-2xl bg-surface p-4 active:opacity-70"
      >
        <Ionicons name="flag-outline" size={22} color={colors.inkMuted} />
        <View className="flex-1">
          <Text className="text-base font-semibold text-ink">{t('goals.setGoal')}</Text>
          <Text className="text-sm text-inkMuted">{t('goals.setGoalHint')}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
      </Pressable>
    );
  }

  const { goal, folderName, counts, plan } = progress;
  const place =
    goal.scope.kind === 'library'
      ? t('goals.allCards')
      : goal.scope.folderId === null
        ? t('library.inboxTitle')
        : folderName!;
  const started = counts.total - counts.notStarted;
  const ended = plan.status === 'ended';
  const statusText =
    plan.status === 'ended'
      ? t('goals.ended', { learned: counts.learned, total: counts.total })
      : plan.status === 'all-started'
        ? t('goals.allStarted', { date: formatDay(goal.deadline) })
        : plan.status === 'behind'
          ? t('goals.behind', { count: plan.dailyNew })
          : t('goals.onTrack');

  return (
    <View testID="goal-card" className="gap-3 rounded-2xl bg-surface p-4">
      <Pressable
        onPress={openGoalForm}
        accessibilityRole="button"
        accessibilityHint={t('goals.edit')}
        className="flex-row items-center gap-2 active:opacity-60"
      >
        <Ionicons name="flag" size={20} color={colors.ink} />
        <View className="flex-1">
          <Text className="text-base font-semibold text-ink" numberOfLines={1}>
            {t('goals.cardTitle', { place })}
          </Text>
          <Text className="text-sm text-inkMuted">
            {t('goals.deadline', { date: formatDay(goal.deadline) })}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
      </Pressable>

      {!ended && plan.dailyNew > 0 ? (
        <Text testID="goal-today" className="text-lg text-ink">
          {plan.doneToday >= plan.dailyNew
            ? t('goals.todayDone')
            : t('goals.today', { done: plan.doneToday, count: plan.dailyNew })}
        </Text>
      ) : null}

      <View className="gap-1.5">
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: counts.total, now: started }}
          className="h-2 overflow-hidden rounded-full bg-field"
        >
          {/* Width from data: Tailwind has no class for an arbitrary percentage. */}
          <View
            className="h-full rounded-full bg-ink"
            style={{ width: `${counts.total ? (100 * started) / counts.total : 0}%` }}
          />
        </View>
        <Text className="text-sm text-inkMuted">
          {t('goals.started', { started, total: counts.total, learned: counts.learned })}
        </Text>
      </View>

      <Text
        testID="goal-status"
        className={`text-sm ${plan.status === 'behind' ? 'text-danger' : 'text-inkMuted'}`}
      >
        {statusText}
      </Text>

      <Pressable
        onPress={() =>
          ended
            ? openGoalForm()
            : openStudy(goal.scope.kind === 'library' ? undefined : goal.scope.folderId)
        }
        accessibilityRole="button"
        className="items-center rounded-xl bg-field py-3 active:opacity-70"
      >
        <Text className="text-base font-semibold text-ink">
          {ended ? t('goals.newGoal') : t('goals.studyGoal')}
        </Text>
      </Pressable>
    </View>
  );
}
