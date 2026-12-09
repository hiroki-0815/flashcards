// Study Coach, words first (P4): the plan card. Shown only for a plan worked out for exactly the
// draft as it is (the conversation never offers it while a plan is being worked out). The
// outlook first (when the target is likely memorized), then the daily time and the deadline.
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { Chip } from '@/components/ui/Chip';

import { useFormatDay } from '../../components/useFormatDay';
import { ActionButton } from '../../coach/components/CoachOptions';
import type { Target } from '../../memorization';
import { wordsForTarget } from '../../memorizationOutlook';
import { targetChoices, type Draft, type PlanResult } from '../planConversation';

export function PlanCoachCard({
  result,
  draft,
  wordsName,
  onTarget,
  onChangeTime,
  onDeadline,
  onNoDeadline,
  onReminders,
  onConfirm,
}: {
  result: PlanResult;
  draft: Draft;
  /** The chosen places' names. */
  wordsName: string;
  onTarget: (target: Target) => void;
  onChangeTime: () => void;
  onDeadline: () => void;
  onNoDeadline: () => void;
  onReminders: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const { plan, confidence } = result;
  const words = plan.totalWords;
  const check = plan.deadline;
  const rule = check?.estimable ? check.newWords : null;
  return (
    <View testID="plan-card" className="gap-3 rounded-2xl bg-surface p-4">
      <Text className="text-lg font-semibold text-ink">{t('planCoach.cardTitle')}</Text>
      <Text className="text-base text-inkMuted">
        {t('planCoach.cardWords', { count: words, name: wordsName })}
      </Text>

      <View className="gap-1">
        <Text className="text-base font-semibold text-ink">
          {t('planCoach.cardOutlook', {
            targetWords: wordsForTarget(plan.target, words),
            words,
            percent: Math.round(plan.target * 100),
          })}
        </Text>
        {plan.recommendation === 'usualLearner' ? (
          plan.typical?.reached && plan.minutes === plan.typical.minutes ? (
            <Text testID="plan-card-usual" className="text-base text-ink">
              {t('planCoach.cardUsual', { date: formatDay(plan.typical.reached.likely) })}
            </Text>
          ) : (
            <Text className="text-base text-ink">{t('planCoach.cardNoDate')}</Text>
          )
        ) : plan.reached ? (
          <>
            <Text testID="plan-card-likely" className="text-base text-ink">
              {t('planCoach.cardLikely', { date: formatDay(plan.reached.likely) })}
            </Text>
            {plan.reached.late !== plan.reached.likely ? (
              <Text className="text-sm text-inkMuted">
                {plan.reached.late
                  ? t('planCoach.cardLate', { date: formatDay(plan.reached.late) })
                  : t('planCoach.cardLateOpen')}
              </Text>
            ) : null}
          </>
        ) : (
          <Text className="text-base text-ink">{t('planCoach.cardNoDate')}</Text>
        )}
        {plan.recommendation === 'usualLearner' ? (
          <Text className="text-sm text-inkMuted">{t('planCoach.cardUsualNote')}</Text>
        ) : confidence === 'provisional' ? (
          <Text className="text-sm text-inkMuted">{t('planCoach.cardProvisional')}</Text>
        ) : null}
      </View>

      <View className="gap-1">
        <Text testID="plan-card-minutes" className="text-base text-ink">
          {t('planCoach.cardMinutes', { minutes: plan.minutes })}
        </Text>
        <Text className="text-sm text-inkMuted">
          {rule?.kind === 'by'
            ? t('planCoach.cardSpread', { date: formatDay(rule.lastNewDay) })
            : t('planCoach.cardFlexible')}
        </Text>
      </View>

      {plan.reviews.goalDueToday + plan.reviews.otherAnswersToday > 0 ? (
        <Text testID="plan-card-reviews" className="text-sm text-inkMuted">
          {t('planCoach.cardReviewsToday', {
            goal: plan.reviews.goalDueToday,
            other: plan.reviews.otherAnswersToday,
          })}
        </Text>
      ) : null}

      {check ? (
        <View className="gap-1">
          <Text className="text-base text-ink">
            {t('planCoach.cardDeadline', { date: formatDay(check.deadline) })}
          </Text>
          <Text className="text-sm text-inkMuted">
            {!check.estimable
              ? t('planCoach.cardDeadlineCannot')
              : check.likelihood === 'likely'
                ? t('planCoach.cardDeadlineLikely')
                : check.likelihood === 'possible'
                  ? t('planCoach.cardDeadlinePossible')
                  : t('planCoach.cardDeadlineUnlikely', { count: check.realistic.words })}
          </Text>
        </View>
      ) : null}

      <Text className="text-base text-ink">
        {draft.reminderTimes?.length
          ? t('planCoach.cardReminders', {
              times: draft.reminderTimes.join(t('planCoach.listSeparator')),
            })
          : t('planCoach.cardNoReminders')}
      </Text>

      <View className="gap-2">
        <Text className="text-sm text-inkMuted">{t('planCoach.cardTarget')}</Text>
        <View className="flex-row flex-wrap gap-2">
          {targetChoices(words).map((target) => (
            <Chip
              key={target}
              testID={`plan-target-${Math.round(target * 100)}`}
              label={t('planCoach.cardTargetOption', { percent: Math.round(target * 100) })}
              selected={draft.target === target}
              onPress={() => draft.target !== target && onTarget(target)}
            />
          ))}
        </View>
      </View>

      <View className="gap-2 pt-1">
        <ActionButton
          primary
          testID="plan-start"
          label={t('planCoach.startPlan')}
          onPress={onConfirm}
        />
        <ActionButton
          testID="plan-change-time"
          label={t('planCoach.cardChangeTime')}
          onPress={onChangeTime}
        />
        {check ? (
          <ActionButton
            testID="plan-no-deadline"
            label={t('planCoach.cardRemoveDeadline')}
            onPress={onNoDeadline}
          />
        ) : (
          <ActionButton
            testID="plan-deadline"
            label={t('planCoach.cardAddDeadline')}
            onPress={onDeadline}
          />
        )}
        <ActionButton
          quiet
          testID="plan-reminders"
          label={t('planCoach.cardChangeReminders')}
          onPress={onReminders}
        />
      </View>
    </View>
  );
}
