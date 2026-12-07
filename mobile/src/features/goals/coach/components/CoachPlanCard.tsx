// The plan, shown in the conversation: what, by when, how long a day, the workload (new cards
// and reviews, from the planning engine), a compact daily schedule, "Why this plan works", the
// final-check switch and the one button that saves. Tap a row to change that answer. A journey
// (adaptive plan) shows its words, time, two steps and that it adjusts itself; its workload is
// in "Plan details". It has no last day, so no final check.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Switch, Text, View } from 'react-native';

import colors from '@/theme/colors';

import { ScheduleChart } from '../../components/ScheduleChart';
import { useFormatDay } from '../../components/useFormatDay';
import type { CoachPlan } from '../coachEngine';
import { dayOf, type CoachAnswers, type CoachSlot } from '../coachState';
import { ActionButton } from './CoachOptions';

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
  const [details, setDetails] = useState(false);
  const { preview, journey, ownPace } = plan;
  const edit = (slot: CoachSlot) => (active ? () => onEdit(slot) : undefined);
  const times = answers.reminderTimes ?? [];

  return (
    <View testID="coach-plan" className="gap-3 rounded-2xl border border-line bg-surface p-4">
      <Text accessibilityRole="header" className="text-lg font-semibold text-ink">
        {t('coach.planTitle')}
      </Text>
      {/* A journey or at my own pace: the adaptive plan (estimates, no deadline to keep). */}
      {journey || ownPace ? (
        <>
          <View>
            <Row
              icon="folder-outline"
              text={placeName}
              onPress={edit('places')}
              testID="plan-places"
            />
            <Row
              icon="book-outline"
              text={t('coach.planWords', { count: plan.words })}
              testID="plan-words"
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
            {journey ? (
              <>
                <Row
                  icon="flag-outline"
                  text={t('coach.planStep1', {
                    date: formatDay(journey.milestoneOn),
                    count: journey.milestoneWords,
                  })}
                  onPress={edit('deadline')}
                  testID="plan-step1"
                />
                <Row
                  icon="trophy-outline"
                  text={
                    journey.finishOn
                      ? t('coach.planStep2', {
                          date: formatDay(journey.finishOn),
                          total: plan.words,
                        })
                      : t('coach.planStep2Open', { total: plan.words })
                  }
                  testID="plan-step2"
                />
              </>
            ) : ownPace ? (
              <>
                <Row
                  icon="leaf-outline"
                  text={t('coach.planOwnPace')}
                  onPress={edit('deadline')}
                  testID="plan-own-pace"
                />
                <Row
                  icon="trophy-outline"
                  text={
                    ownPace.finishOn
                      ? t('coach.planOwnPaceFinish', { date: formatDay(ownPace.finishOn) })
                      : t('coach.planOwnPaceOpen')
                  }
                  testID="plan-own-pace-finish"
                />
              </>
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
          <Text testID="plan-adaptive" className="text-sm leading-5 text-inkMuted">
            {t('coach.planAdaptive')}
          </Text>
          <Pressable
            onPress={() => setDetails(!details)}
            accessibilityRole="button"
            accessibilityLabel={t('coach.planDetails')}
            accessibilityState={{ expanded: details }}
            className="flex-row items-center gap-2 border-t border-line pt-3 active:opacity-60"
          >
            <Ionicons name="stats-chart-outline" size={18} color={colors.inkMuted} />
            <Text className="flex-1 text-base font-semibold text-ink">
              {t('coach.planDetails')}
            </Text>
            <Ionicons
              name={details ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={colors.subtle}
            />
          </Pressable>
          {details ? (
            <View testID="plan-details" className="gap-1">
              <Row
                icon="add-circle-outline"
                text={t('coach.planNewToday', { count: preview.dailyNew })}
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
              <ScheduleChart days={preview.days} overdueMinutes={0} testID="coach-schedule" />
            </View>
          ) : null}
        </>
      ) : (
        <>
          <View>
            <Row
              icon="folder-outline"
              text={placeName}
              onPress={edit('places')}
              testID="plan-places"
            />
            <Row
              icon="calendar-outline"
              text={t('coach.planDeadline', {
                date: formatDay(dayOf(answers.deadline)!),
                count: plan.days,
              })}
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

          <ScheduleChart
            days={preview.days}
            overdueMinutes={preview.overdue.minutes}
            testID="coach-schedule"
          />

          {answers.minutes != null && !preview.feasibility.fits ? (
            <Text testID="plan-not-fit" className="text-base font-semibold text-danger">
              {t('coach.planNotFit', { minutes: answers.minutes, busiest: preview.busiestMinutes })}
            </Text>
          ) : null}
        </>
      )}
      {/* A journey or at my own pace has no last day: no final check. */}
      {journey || ownPace ? null : (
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
      )}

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
