import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { openFinalCheck, openStudy } from '@/features/study/studyLinks';
import { now } from '@/lib/clock';
import colors from '@/theme/colors';

import { finalCheckOpen } from '../finalCheckService';
import { useFinalCheckResult, useGoalActions, useGoalProgress } from '../useGoals';
import { useFormatDay } from './useFormatDay';

const openGoalForm = () => router.push('/goal');
/** A new goal is made with the Study Coach; the form is for changing, pausing and ending one. */
const openCoach = () => router.push('/coach');

/**
 * The study goal on Today: today's new cards against the plan, overall progress, and a button
 * to study the goal's cards. Without a goal, a small row to set one.
 */
export function GoalCard() {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const progress = useGoalProgress();
  const { end, resume } = useGoalActions();
  const checkResult = useFinalCheckResult(progress?.goal.finalCheck ? progress.goal.id : null);

  if (!progress) {
    return (
      <Pressable
        testID="set-goal"
        onPress={openCoach}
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

  const { goal, places, placesGone, counts, plan } = progress;
  const place = places
    .filter((p) => !p.missing)
    .map((p) =>
      p.scope.kind === 'library'
        ? t('goals.allCards')
        : p.scope.folderId === null
          ? t('library.inboxTitle')
          : p.folderName!,
    )
    .join(' · ');
  // Studies the goal's place; with several places, all cards (today's queue covers them).
  const livePlaces = places.filter((p) => !p.missing);
  const firstScope = livePlaces.length === 1 ? livePlaces[0].scope : { kind: 'library' as const };
  const paused = goal.status === 'paused';
  const started = counts.total - counts.notStarted;
  const ended = plan.status === 'ended';
  const statusText = placesGone
    ? t('goals.placesGone')
    : paused
      ? t('goals.paused')
      : plan.status === 'ended'
      ? t('goals.result', { learned: counts.learned, total: counts.total })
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
            {placesGone ? t('goals.newTitle') : t('goals.cardTitle', { place })}
          </Text>
          <Text className="text-sm text-inkMuted">
            {t('goals.deadline', { date: formatDay(goal.deadline) })}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
      </Pressable>

      {!ended && !paused && !placesGone && plan.dailyNew > 0 ? (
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

      {checkResult?.finished ? (
        <Text testID="goal-final-result" className="text-base font-semibold text-ink">
          {t('goals.finalResult', { recalled: checkResult.recalled, count: checkResult.total })}
        </Text>
      ) : null}
      {finalCheckOpen(goal, now()) && !placesGone && counts.total > 0 && !checkResult?.finished ? (
        <Pressable
          onPress={() => openFinalCheck(goal.id)}
          accessibilityRole="button"
          className="items-center rounded-xl bg-ink py-3 active:opacity-80"
        >
          <Text className="text-base font-semibold text-surface">
            {t('goals.startFinalCheck', { count: counts.total })}
          </Text>
        </Pressable>
      ) : null}

      <Pressable
        onPress={() => {
          if (placesGone) end();
          else if (paused) resume();
          else if (ended) openGoalForm();
          else openStudy(firstScope.kind === 'library' ? undefined : firstScope.folderId);
        }}
        accessibilityRole="button"
        className="items-center rounded-xl bg-field py-3 active:opacity-70"
      >
        <Text className="text-base font-semibold text-ink">
          {placesGone
            ? t('goals.end')
            : paused
              ? t('goals.resume')
              : ended
                ? t('goals.newGoal')
                : t('goals.studyGoal')}
        </Text>
      </Pressable>
    </View>
  );
}
