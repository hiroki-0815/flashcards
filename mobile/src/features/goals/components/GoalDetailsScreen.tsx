import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import { useEffect, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { useTodayPlan } from '@/features/study/useStudyCards';
import { goBackOr } from '@/lib/navigation';
import colors from '@/theme/colors';

import { isAdaptive } from '../goalService';
import { useGoalActions, useGoalProgress, useGoalWorkload, useJourneyProgress } from '../useGoals';
import { useSavedGoalOutlook } from '../useMemorizationOutlook';
import { ContinueLearning } from './ContinueLearning';
import { FinalCheckSection } from './FinalCheckSection';
import { MemorizationOutlookView, TargetChoice } from './MemorizationOutlookView';
import { ScheduleChart } from './ScheduleChart';
import { useFormatDay } from './useFormatDay';
import { usePlaceName } from './usePlaceName';

const openGoalForm = () => router.push('/goal');

function Row({
  icon,
  text,
  testID,
}: {
  icon: ComponentProps<typeof Ionicons>['name'];
  text: string;
  testID: string;
}) {
  return (
    <View className="flex-row items-center gap-3 py-1.5">
      <Ionicons name={icon} size={18} color={colors.inkMuted} />
      <Text testID={testID} className="flex-1 text-base text-ink">
        {text}
      </Text>
    </View>
  );
}

/**
 * The goal's details (unified study, U4): what Today keeps simple. Today's new words and
 * reviews, progress, the schedule to the deadline, the final check, and changing, pausing or
 * ending the goal (in the goal form).
 */
export function GoalDetailsScreen() {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const progress = useGoalProgress();
  const today = useTodayPlan();
  const workload = useGoalWorkload();
  const journey = useJourneyProgress();
  const { resume } = useGoalActions();
  const place = usePlaceName(progress);
  const outlook = useSavedGoalOutlook(progress);

  // Ended in the form (or another way): nothing left to show here.
  const gone = progress === null;
  useEffect(() => {
    if (gone) goBackOr('/');
  }, [gone]);
  if (!progress) return null;

  const { goal, placesGone, counts, plan } = progress;
  const paused = goal.status === 'paused';
  const ended = plan.status === 'ended';
  const active = !paused && !ended && !placesGone;
  const started = counts.total - counts.notStarted;
  const adaptive = isAdaptive(goal);
  const statusText = placesGone
    ? t('goals.placesGone')
    : paused
      ? t('goals.paused')
      : ended
        ? t('goals.result', { learned: counts.established, total: counts.total })
        : plan.status === 'past-deadline' && goal.deadline
          ? // An all-word goal keeps going after a missed deadline (P4b).
            t('goals.pastDeadline', { date: formatDay(goal.deadline) })
          : adaptive
            ? plan.status === 'all-started'
              ? t('goals.adaptiveAllStarted')
              : null
            : plan.status === 'all-started' && goal.deadline
              ? t('goals.allStarted', { date: formatDay(goal.deadline) })
              : plan.status === 'behind'
                ? t('goals.behind', { count: plan.dailyNew })
                : t('goals.onTrack');

  return (
    <>
      <Stack.Screen options={{ title: t('goals.yourGoal') }} />
      <ScrollView
        className="flex-1 bg-field"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-4 p-4"
      >
        <View className="gap-1 rounded-2xl bg-surface p-4">
          <Text testID="details-place" className="text-xl font-semibold text-ink">
            {placesGone ? t('goals.newTitle') : place}
          </Text>
          {goal.words && !placesGone ? (
            <Text testID="details-words" className="text-base text-inkMuted">
              {t('goals.wordsOf', { count: counts.total, total: progress.wordsInPlaces })}
            </Text>
          ) : null}
          {goal.adaptive && !goal.milestoneOn && goal.minutesPerDay !== null ? (
            <Text testID="details-pace" className="text-base text-ink">
              {t('goals.ownPaceLine', { minutes: goal.minutesPerDay })}
            </Text>
          ) : null}
          <Text testID="details-deadline" className="text-base text-inkMuted">
            {goal.deadline
              ? ended || plan.status === 'past-deadline'
                ? t('goals.deadline', { date: formatDay(goal.deadline) })
                : t('goals.deadlineDaysLeft', {
                    date: formatDay(goal.deadline),
                    count: plan.daysLeft ?? 0,
                  })
              : goal.estimatedFinish
                ? t('goals.estimate', { date: formatDay(goal.estimatedFinish) })
                : t('goals.estimateLater')}
          </Text>
          {statusText ? (
            <Text
              testID="details-status"
              className={`pt-1 text-base ${active && plan.status === 'behind' ? 'text-danger' : 'text-ink'}`}
            >
              {statusText}
            </Text>
          ) : null}
        </View>

        {active ? (
          <View testID="details-outlook" className="gap-2 rounded-2xl bg-surface p-4">
            <MemorizationOutlookView state={outlook} showFirstLearning={!adaptive} />
            {/* Changed in the goal form, like the rest of the goal. */}
            {/* An all-word goal has no target to choose: 90% and 95% are its milestones. */}
            {goal.allWords ? null : <TargetChoice target={goal.coverageTarget} />}
          </View>
        ) : null}

        {/* Two steps only with a chosen day; at its own pace there is no step 1. */}
        {journey?.milestone && journey.milestoneOn ? (
          <View testID="details-steps" className="gap-1 rounded-2xl bg-surface p-4">
            <Text accessibilityRole="header" className="pb-1 text-sm font-semibold text-inkMuted">
              {t('goals.stepsHeader')}
            </Text>
            <Row
              icon="flag-outline"
              text={t(journey.milestone.passed ? 'goals.step1Done' : 'goals.step1Ahead', {
                date: formatDay(journey.milestoneOn),
                count: journey.milestone.words,
              })}
              testID="details-step1"
            />
            <Row
              icon="trophy-outline"
              text={
                journey.finishOn
                  ? t('goals.step2', { date: formatDay(journey.finishOn), total: journey.total })
                  : t('goals.step2Open', { total: journey.total })
              }
              testID="details-step2"
            />
            {journey.movedFrom && journey.finishOn ? (
              <Text testID="details-moved" className="pt-1 text-sm text-inkMuted">
                {t(
                  journey.finishOn < journey.movedFrom ? 'goals.movedEarlier' : 'goals.movedLater',
                  {
                    date: formatDay(journey.finishOn),
                  },
                )}
              </Text>
            ) : null}
          </View>
        ) : null}

        {journey && !journey.milestone && journey.movedFrom && journey.finishOn ? (
          <Text testID="details-moved" className="pt-1 text-sm text-inkMuted">
            {t(journey.finishOn < journey.movedFrom ? 'goals.movedEarlier' : 'goals.movedLater', {
              date: formatDay(journey.finishOn),
            })}
          </Text>
        ) : null}
        {active ? (
          <View className="gap-1 rounded-2xl bg-surface p-4">
            <Text accessibilityRole="header" className="pb-1 text-sm font-semibold text-inkMuted">
              {t('goals.todayHeader')}
            </Text>
            <Row
              icon="add-circle-outline"
              text={
                plan.dailyNew > 0
                  ? t('goals.newToday', { done: plan.doneToday, count: plan.dailyNew })
                  : t('goals.noNewToday')
              }
              testID="details-new"
            />
            <Row
              icon="repeat-outline"
              text={
                today.reviewsLeft > today.goalReviewsLeft
                  ? t('goals.reviewsTodaySplit', {
                      goal: today.goalReviewsLeft,
                      other: today.reviewsLeft - today.goalReviewsLeft,
                    })
                  : t('goals.reviewsToday', { count: today.reviewsLeft })
              }
              testID="details-reviews"
            />
            {today.reviewsDue > today.reviewsLeft ? (
              <Row
                icon="hourglass-outline"
                text={t('today.reviewsWaiting', { count: today.reviewsDue - today.reviewsLeft })}
                testID="details-reviews-waiting"
              />
            ) : null}
            <Row
              icon="time-outline"
              text={
                today.left > 0
                  ? t('today.minutesLeft', { count: Math.max(1, today.minutes) })
                  : t('today.doneForToday')
              }
              testID="details-minutes"
            />
          </View>
        ) : null}

        <View className="gap-2 rounded-2xl bg-surface p-4">
          <Text accessibilityRole="header" className="text-sm font-semibold text-inkMuted">
            {t('goals.progressHeader')}
          </Text>
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: Math.max(counts.total, 1), now: counts.established }}
            className="h-2 overflow-hidden rounded-full bg-field"
          >
            {/* Width from data: Tailwind has no class for an arbitrary percentage. */}
            <View
              className="h-full rounded-full bg-ink"
              style={{
                width: `${counts.total ? (100 * counts.established) / counts.total : 0}%`,
              }}
            />
          </View>
          <Text testID="details-learned" className="text-base text-ink">
            {t('goals.learnedOf', { learned: counts.established, total: counts.total })}
          </Text>
          <Text testID="details-started" className="text-sm text-inkMuted">
            {t('goals.startedOf', { started, total: counts.total })}
          </Text>
        </View>

        {active && workload ? (
          <View className="rounded-2xl bg-surface p-4">
            <ScheduleChart
              days={workload.days}
              overdueMinutes={workload.overdue.minutes}
              testID="details-schedule"
            />
          </View>
        ) : null}

        <FinalCheckSection progress={progress} />

        {ended && !placesGone ? (
          <ContinueLearning minutesPerDay={goal.minutesPerDay} primary />
        ) : null}
        {paused ? (
          <Pressable
            onPress={resume}
            accessibilityRole="button"
            className="items-center rounded-xl bg-ink py-3.5 active:opacity-80"
          >
            <Text className="text-base font-semibold text-surface">{t('goals.resume')}</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={openGoalForm}
          accessibilityRole="button"
          accessibilityHint={t('goals.changeHint')}
          className="items-center rounded-xl bg-surface py-3.5 active:opacity-70"
        >
          <Text className="text-base font-semibold text-ink">{t('goals.change')}</Text>
        </Pressable>
      </ScrollView>
    </>
  );
}
