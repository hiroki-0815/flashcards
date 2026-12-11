import Ionicons from '@expo/vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { ProgressRing } from '@/components/ui/ProgressRing';
import { AddCardButton } from '@/features/cards/components/AddCardButton';
import { GoalCard } from '@/features/goals/components/GoalCard';
import colors from '@/theme/colors';

import { openExtraPractice, openStudy, resumeStudy } from '../studyLinks';
import { useResumableSession } from '../useSessionRun';
import { useLibraryCardCount, useTodayPlan, useTodayStats } from '../useStudyCards';

/**
 * The Today tab (unified study): the streak, today's progress (words studied out of today's
 * list), what's left and about how long, one button, and the goal. The app balances reviews
 * and new words itself; details live on the goal's screen.
 */
export function TodayScreen() {
  const { t } = useTranslation();
  const count = useLibraryCardCount();
  const stats = useTodayStats();
  const plan = useTodayPlan();
  const { resumable } = useResumableSession();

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

  // An interrupted session of today's list continues where it stopped.
  const resumeId = resumable?.kind === 'today' ? resumable.id : null;
  const doneForToday = plan.left === 0 && resumeId === null;
  const total = plan.done + plan.left;
  const start = () => (resumeId ? resumeStudy(resumeId) : openStudy());

  return (
    <ScrollView
      className="flex-1 bg-field"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="gap-6 p-4"
    >
      <View className="items-center gap-5 rounded-2xl bg-surface px-4 py-6">
        <View className="items-center gap-0.5">
          <View testID="streak" accessible className="flex-row items-center gap-2">
            <Ionicons
              name="flame"
              size={22}
              color={stats.streak > 0 ? colors.danger : colors.subtle}
            />
            <Text className="text-lg font-semibold text-ink">
              {stats.streak > 0 ? t('today.streak', { count: stats.streak }) : t('today.noStreak')}
            </Text>
          </View>
          {stats.streak > 0 && !stats.studiedToday ? (
            <Text className="text-sm text-inkMuted">{t('today.keepStreak')}</Text>
          ) : null}
        </View>

        <Text accessibilityRole="header" className="text-sm font-semibold uppercase text-inkMuted">
          {t('today.dailyStudy')}
        </Text>
        <ProgressRing
          value={plan.done}
          max={total}
          accessibilityLabel={t('today.ringA11y', { done: plan.done, count: total })}
        >
          {doneForToday ? (
            <Ionicons name="checkmark" size={56} color={colors.ink} />
          ) : (
            <>
              <Text testID="today-progress" className="text-4xl font-bold text-ink">
                {plan.done}/{total}
              </Text>
              <Text className="text-sm text-inkMuted">{t('today.wordsStudied')}</Text>
            </>
          )}
        </ProgressRing>

        {doneForToday ? (
          <View className="items-center gap-1">
            <Text testID="today-left" className="text-xl font-semibold text-ink">
              {t('today.doneForToday')}
            </Text>
            <Text className="text-center text-base text-inkMuted">{t('today.doneHint')}</Text>
          </View>
        ) : (
          <View className="items-center gap-1">
            <Text testID="today-left" className="text-xl font-semibold text-ink">
              {t('today.wordsLeft', { count: plan.left })}
            </Text>
            <Text testID="today-minutes" className="text-base text-inkMuted">
              {t('today.minutesLeft', { count: Math.max(1, plan.minutes) })}
            </Text>
            {plan.reviewsDue > plan.reviewsLeft ? (
              // Today's list is what fits the daily time; the rest is said, never hidden.
              <Text testID="today-waiting" className="text-center text-sm text-inkMuted">
                {t('today.reviewsWaiting', { count: plan.reviewsDue - plan.reviewsLeft })}
              </Text>
            ) : null}
            {plan.goal && plan.reviewsLeft > plan.goalReviewsLeft ? (
              // The goal's words apart from the rest of the library's reviews.
              <Text testID="today-split" className="text-center text-sm text-inkMuted">
                {t('today.leftSplit', {
                  goal: plan.newLeft + plan.goalReviewsLeft,
                  count: plan.reviewsLeft - plan.goalReviewsLeft,
                })}
              </Text>
            ) : null}
          </View>
        )}

        <View className="w-full">
          {doneForToday ? (
            <Pressable
              onPress={() => openExtraPractice(false)}
              accessibilityRole="button"
              className="items-center rounded-2xl border border-line bg-surface py-5 active:opacity-70"
            >
              <Text className="text-lg font-semibold text-ink">{t('study.extraPractice')}</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={start}
              accessibilityRole="button"
              className="items-center rounded-2xl bg-ink py-5 active:opacity-80"
            >
              <Text className="text-lg font-semibold text-surface">
                {plan.done > 0 || resumeId ? t('today.continueStudying') : t('today.startStudying')}
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      <GoalCard learned={stats.established} total={stats.total} />
    </ScrollView>
  );
}
