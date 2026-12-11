// When the goal's words will likely be memorized (memory established), first and largest; then
// whether the deadline works, why not and what would (each from the engine's own simulation);
// then, smaller, when every word is first studied and the time it takes to keep them. Plain
// words only: no percent chances, no FSRS terms. Used by the coach's plan and the goal screens.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { now } from '@/lib/clock';
import colors from '@/theme/colors';

import type { DeadlineAlternative } from '../deadline';
import { toDayKey, type DayKey } from '../goalPlan';
import type { DayRange } from '../memorization';
import { TARGETS, type Target } from '../memorization';
import type { Outlook } from '../memorizationOutlook';
import type { OutlookState } from '../useMemorizationOutlook';
import { useFormatDay } from './useFormatDay';
import { useFormatPeriod } from './useFormatPeriod';

const percentOf = (outlook: Outlook) => Math.round(outlook.target * 100);

export function MemorizationOutlookView({
  state,
  onApplyMinutes,
  onApplyDay,
  showFirstLearning = true,
}: {
  state: OutlookState;
  /** False where the screen already shows when every word is first studied. */
  showFirstLearning?: boolean;
  /** Where the plan can still change (the coach): tapping a suggestion uses it. */
  onApplyMinutes?: (minutes: number) => void;
  onApplyDay?: (day: DayKey) => void;
}) {
  const { t } = useTranslation();
  const outlook =
    state.status === 'ready' ? state.outlook : state.status === 'loading' ? state.previous : null;
  const updating = state.status === 'loading' && outlook !== null;

  return (
    <View testID="outlook" className="gap-2">
      <View className="flex-row items-center gap-2">
        <Ionicons name="ribbon-outline" size={18} color={colors.inkMuted} />
        <Text accessibilityRole="header" className="flex-1 text-base font-semibold text-ink">
          {t('outlook.title')}
        </Text>
        {updating ? (
          <Text testID="outlook-updating" className="text-sm text-inkMuted">
            {t('outlook.updating')}
          </Text>
        ) : null}
      </View>
      {outlook ? (
        // Dimmed while a newer outlook is worked out.
        <View className={`gap-2 ${updating ? 'opacity-50' : ''}`}>
          <OutlookBody
            outlook={outlook}
            showFirstLearning={showFirstLearning}
            onApplyMinutes={updating ? undefined : onApplyMinutes}
            onApplyDay={updating ? undefined : onApplyDay}
          />
        </View>
      ) : state.status === 'failed' ? (
        <Text testID="outlook-failed" className="text-sm text-inkMuted">
          {t('outlook.failed')}
        </Text>
      ) : (
        <View className="flex-row items-center gap-2">
          <ActivityIndicator size="small" />
          <Text testID="outlook-loading" className="text-sm text-inkMuted">
            {t('outlook.loading')}
          </Text>
        </View>
      )}
    </View>
  );
}

function OutlookBody({
  outlook,
  showFirstLearning,
  onApplyMinutes,
  onApplyDay,
}: {
  outlook: Outlook;
  showFirstLearning: boolean;
  onApplyMinutes?: (minutes: number) => void;
  onApplyDay?: (day: DayKey) => void;
}) {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const formatPeriod = useFormatPeriod(toDayKey(now()));
  const { period, deadline } = outlook;
  const all = outlook.allWords;
  const today = toDayKey(now());
  /**
   * A milestone's day: "around Jan 22", or reached already. `byMonth` (95%): its runs can split
   * into an early and a late group, so it is a period by month ("around Aug–Sep").
   */
  const milestoneDay = (range: DayRange | null, byMonth = false) =>
    !range
      ? t('outlook.milestoneNone')
      : range.likely <= today
        ? t('outlook.milestoneReached')
        : t('outlook.around', { date: byMonth ? formatPeriod(range) : formatDay(range.likely) });
  return (
    <>
      <Text testID="outlook-target" className="text-sm text-inkMuted">
        {all
          ? t('outlook.allTarget', { count: outlook.totalWords })
          : t('outlook.target', {
              percent: percentOf(outlook),
              total: outlook.totalWords,
              count: outlook.targetWords,
            })}
      </Text>

      {all ? (
        // All words (P4b): when every word is likely memorized (by month), then the milestones.
        <View className="gap-1">
          {period.kind === 'range' ? (
            <Text testID="outlook-all" className="text-lg font-semibold text-ink">
              {t('outlook.allPeriod', {
                period: formatPeriod({ likely: period.likely, late: period.late }),
              })}
            </Text>
          ) : (
            <Text testID="outlook-period" className="text-lg font-semibold text-ink">
              {period.kind === 'reached'
                ? t('outlook.allReached')
                : all.unsure
                  ? t('outlook.allUnsure')
                  : all.timeLimited
                    ? t('outlook.allNotWithinYearAtTime', { minutes: all.minutes })
                    : t('outlook.allNotWithinYear')}
            </Text>
          )}
          <View testID="outlook-milestone-90" className="flex-row justify-between gap-3">
            <Text className="text-base text-ink">{t('outlook.milestone90')}</Text>
            <Text className="text-base text-ink">{milestoneDay(all.milestones.held90)}</Text>
          </View>
          <View testID="outlook-milestone-95" className="flex-row justify-between gap-3">
            <Text className="text-base text-ink">{t('outlook.milestone95')}</Text>
            <Text className="text-base text-ink">{milestoneDay(all.milestones.held95, true)}</Text>
          </View>
        </View>
      ) : period.kind === 'range' ? (
        <View>
          <Text testID="outlook-likely" className="text-lg font-semibold text-ink">
            {t('outlook.likely', { date: formatDay(period.likely) })}
          </Text>
          {period.late !== period.likely ? (
            <Text testID="outlook-late" className="text-base text-inkMuted">
              {period.late
                ? t('outlook.late', { date: formatDay(period.late) })
                : t('outlook.lateOpen')}
            </Text>
          ) : null}
        </View>
      ) : (
        <Text testID="outlook-period" className="text-lg font-semibold text-ink">
          {t(
            period.kind === 'reached'
              ? 'outlook.reached'
              : period.kind === 'notWithinYear'
                ? 'outlook.notWithinYear'
                : 'outlook.cannotEstimate',
          )}
        </Text>
      )}

      {deadline ? (
        <View className="gap-1">
          <Text
            testID="outlook-deadline"
            className={`text-base ${deadline.estimable && deadline.likelihood === 'unlikely' ? 'font-semibold text-danger' : 'text-ink'}`}
          >
            {!deadline.estimable
              ? t('outlook.deadlineCannotEstimate', { date: formatDay(deadline.day) })
              : deadline.likelihood === 'likely'
                ? t('outlook.deadlineLikely', { date: formatDay(deadline.day) })
                : deadline.likelihood === 'possible'
                  ? t('outlook.deadlinePossible', { date: formatDay(deadline.day) })
                  : t('outlook.deadlineUnlikely', {
                      date: formatDay(deadline.day),
                      count: deadline.realisticWords,
                    })}
          </Text>
          {deadline.estimable && deadline.reason ? (
            <Text testID="outlook-reason" className="text-sm leading-5 text-inkMuted">
              {t(
                deadline.reason === 'time'
                  ? 'outlook.reasonTime'
                  : deadline.reason === 'consolidation'
                    ? 'outlook.reasonConsolidation'
                    : 'outlook.reasonBoth',
              )}
            </Text>
          ) : null}
          {deadline.estimable && deadline.alternatives.length > 0 ? (
            <View testID="outlook-alternatives" className="gap-1 pt-1">
              <Text className="text-sm font-semibold text-ink">
                {t('outlook.alternativesTitle')}
              </Text>
              {deadline.alternatives.map((alternative) => (
                <Alternative
                  key={alternative.kind}
                  alternative={alternative}
                  onApplyMinutes={onApplyMinutes}
                  onApplyDay={onApplyDay}
                />
              ))}
            </View>
          ) : null}
          {deadline.estimable &&
          deadline.likelihood !== 'likely' &&
          !deadline.alternatives.some((alternative) => alternative.kind === 'laterDay') ? (
            <Text testID="outlook-no-later-day" className="text-sm leading-5 text-inkMuted">
              {t('outlook.noLaterDay')}
            </Text>
          ) : null}
        </View>
      ) : null}

      {outlook.notes.map((note) => (
        <Text
          key={note}
          testID={`outlook-note-${note}`}
          className="text-sm leading-5 text-inkMuted"
        >
          {t(
            note === 'newLearner'
              ? 'outlook.noteNewLearner'
              : note === 'highTarget'
                ? 'outlook.noteHighTarget'
                : note === 'typicalLearner'
                  ? 'outlook.noteTypicalLearner'
                  : 'outlook.noteWideRange',
          )}
        </Text>
      ))}

      {(showFirstLearning && outlook.firstLearning) || outlook.maintenanceMinutes !== null ? (
        <View className="gap-0.5 border-t border-line pt-2">
          {showFirstLearning && outlook.firstLearning ? (
            <Text testID="outlook-first-learning" className="text-sm text-inkMuted">
              {t('outlook.firstLearning', { date: formatDay(outlook.firstLearning.likely) })}
            </Text>
          ) : null}
          {outlook.maintenanceMinutes !== null ? (
            <Text testID="outlook-maintenance" className="text-sm text-inkMuted">
              {t('outlook.maintenance', { minutes: outlook.maintenanceMinutes })}
            </Text>
          ) : null}
        </View>
      ) : null}
    </>
  );
}

function Alternative({
  alternative,
  onApplyMinutes,
  onApplyDay,
}: {
  alternative: DeadlineAlternative;
  onApplyMinutes?: (minutes: number) => void;
  onApplyDay?: (day: DayKey) => void;
}) {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const text =
    alternative.kind === 'moreMinutes'
      ? t('outlook.altMinutes', { minutes: alternative.minutesPerDay })
      : alternative.kind === 'laterDay'
        ? t('outlook.altLaterDay', { date: formatDay(alternative.day) })
        : t('outlook.altFewerWords', { count: alternative.words });
  const apply =
    alternative.kind === 'moreMinutes' && onApplyMinutes
      ? () => onApplyMinutes(alternative.minutesPerDay)
      : alternative.kind === 'laterDay' && onApplyDay
        ? () => onApplyDay(alternative.day)
        : undefined;
  const content = (
    <>
      <Ionicons
        name={apply ? 'arrow-forward-circle-outline' : 'ellipse-outline'}
        size={apply ? 18 : 8}
        color={colors.inkMuted}
      />
      <Text
        testID={`outlook-alt-${alternative.kind}`}
        className="flex-1 text-sm leading-5 text-ink"
      >
        {text}
      </Text>
    </>
  );
  return apply ? (
    <Pressable
      onPress={apply}
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityHint={t('outlook.applyHint')}
      className="flex-row items-center gap-2 rounded-xl bg-field px-3 py-2 active:opacity-70"
    >
      {content}
    </Pressable>
  ) : (
    <View className="flex-row items-center gap-2 px-1 py-1">{content}</View>
  );
}

/** One line for Today's goal card: the likely day for the goal's target. */
export function OutlookLine({ state }: { state: OutlookState }) {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const formatPeriod = useFormatPeriod(toDayKey(now()));
  const outlook = state.status === 'ready' ? state.outlook : null;
  if (!outlook) return null;
  const percent = percentOf(outlook);
  const { period } = outlook;
  const today = toDayKey(now());
  const next90 = outlook.allWords?.milestones.held90;
  const text = outlook.allWords
    ? // All words: the next milestone (90%) while it is ahead, and every word by month.
      period.kind === 'range'
      ? next90 && next90.likely > today
        ? t('outlook.lineAllWith90', {
            d90: formatDay(next90.likely),
            period: formatPeriod({ likely: period.likely, late: period.late }),
          })
        : t('outlook.lineAll', {
            period: formatPeriod({ likely: period.likely, late: period.late }),
          })
      : period.kind === 'reached'
        ? t('outlook.allReached')
        : outlook.allWords.unsure
          ? t('outlook.lineAllUnsure')
          : outlook.allWords.timeLimited
            ? t('outlook.lineAllNotWithinYearAtTime')
            : t('outlook.lineAllNotWithinYear')
    : period.kind === 'range'
      ? t('outlook.line', { percent, date: formatDay(period.likely) })
      : period.kind === 'reached'
        ? t('outlook.lineReached', { percent })
        : period.kind === 'notWithinYear'
          ? t('outlook.lineNotWithinYear', { percent })
          : null;
  return text ? (
    <Text testID="goal-outlook" className="text-sm text-ink">
      {text}
    </Text>
  ) : null;
}

/** The goal's target: 90% (the default), 95% or 100% of its words. */
export function TargetChoice({
  target,
  onChange,
}: {
  target: Target;
  /** Absent: shown, not changeable. */
  onChange?: (target: Target) => void;
}) {
  const { t } = useTranslation();
  return (
    <View className="flex-row items-center gap-2">
      <Text className="text-sm text-inkMuted">{t('outlook.targetLabel')}</Text>
      {TARGETS.map((option) => {
        const selected = option === target;
        return (
          <Pressable
            key={option}
            testID={`target-${Math.round(option * 100)}`}
            onPress={onChange ? () => onChange(option) : undefined}
            disabled={!onChange}
            accessibilityRole="button"
            accessibilityState={{ selected, disabled: !onChange }}
            className={`rounded-full px-3 py-1 ${selected ? 'bg-ink' : 'bg-field'} ${onChange ? 'active:opacity-70' : ''}`}
          >
            <Text className={`text-sm font-semibold ${selected ? 'text-surface' : 'text-ink'}`}>
              {t('outlook.targetOption', { percent: Math.round(option * 100) })}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
