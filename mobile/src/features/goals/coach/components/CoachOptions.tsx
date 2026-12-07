// The options under the coach's latest message: tap to answer (one-handed, no typing needed).
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { Chip } from '@/components/ui/Chip';

import { useFormatDay } from '../../components/useFormatDay';
import { DEADLINE_PRESETS, MINUTE_CHOICES, TIME_CHOICES } from '../../goalChoices';
import { addDays, type DayKey } from '../../goalPlan';
import { MAX_REMINDER_TIMES } from '../../reminders';
import type { PlaceOption } from '../coachEngine';
import { LIBRARY_PLACE } from '../coachPlaces';
import { dayOf, OWN_PACE, type OwnPaceAnswer } from '../coachState';

/** Folders shown before "More…": the most cards still to learn first. */
const TOP_FOLDERS = 5;
const MAX_GOAL_DAYS = 365;

/** A wide action button (the next step), easy to reach with a thumb. */
export function ActionButton({
  label,
  detail,
  onPress,
  primary = false,
  quiet = false,
  disabled = false,
  testID,
}: {
  label: string;
  /** A small text link instead of a button (a choice the coach does not recommend). */
  quiet?: boolean;
  /** A second, smaller line (e.g. what an alternative means in numbers). */
  detail?: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  testID?: string;
}) {
  if (quiet) {
    return (
      <Pressable
        testID={testID}
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        hitSlop={8}
        className="items-center py-2 active:opacity-60"
      >
        <Text className="text-sm text-inkMuted underline">{label}</Text>
      </Pressable>
    );
  }
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      className={`items-center rounded-xl px-4 py-3.5 active:opacity-70 ${primary ? 'bg-ink' : 'bg-surface'} ${disabled ? 'opacity-40' : ''}`}
    >
      <Text className={`text-base font-semibold ${primary ? 'text-surface' : 'text-ink'}`}>
        {label}
      </Text>
      {detail ? (
        <Text className={`mt-0.5 text-sm ${primary ? 'text-surface' : 'text-inkMuted'}`}>
          {detail}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function PlacePicker({
  places,
  initial,
  onDone,
}: {
  places: PlaceOption[];
  initial: string[];
  onDone: (placeIds: string[]) => void;
}) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<string[]>(initial);
  const [all, setAll] = useState(false);
  const library = places.find((p) => p.id === LIBRARY_PLACE);
  const others = places
    .filter((p) => p.id !== LIBRARY_PLACE)
    .sort((a, b) => b.notStarted - a.notStarted || a.name.localeCompare(b.name));
  // Chosen places always stay visible, even beyond the first few.
  const shown = all ? others : others.filter((p, i) => i < TOP_FOLDERS || chosen.includes(p.id));
  const toggle = (id: string) => {
    if (id === LIBRARY_PLACE) return setChosen(chosen.includes(id) ? [] : [id]);
    const rest = chosen.filter((c) => c !== LIBRARY_PLACE);
    setChosen(rest.includes(id) ? rest.filter((c) => c !== id) : [...rest, id]);
  };
  return (
    <View className="gap-3">
      <View className="flex-row flex-wrap gap-2">
        {[...(library ? [library] : []), ...shown].map((p) => (
          <Chip
            key={p.id}
            role="checkbox"
            label={`${p.name} · ${p.cards}`}
            selected={chosen.includes(p.id)}
            onPress={() => toggle(p.id)}
          />
        ))}
        {!all && shown.length < others.length ? (
          <Chip
            role="button"
            label={t('coach.more')}
            selected={false}
            onPress={() => setAll(true)}
          />
        ) : null}
      </View>
      <ActionButton
        primary
        // Says what the tap does: "Use these 2 folders", not just "Done".
        label={
          chosen.length === 0
            ? t('coach.pickPlace')
            : chosen.includes(LIBRARY_PLACE)
              ? t('coach.useAllCards')
              : chosen.length === 1
                ? t('coach.useOnePlace')
                : t('coach.usePlaces', { count: chosen.length })
        }
        disabled={chosen.length === 0}
        onPress={() => onDone(places.map((p) => p.id).filter((id) => chosen.includes(id)))}
      />
    </View>
  );
}

export function DeadlinePicker({
  today,
  initial,
  recommended,
  onDone,
}: {
  today: DayKey;
  initial: DayKey | OwnPaceAnswer | undefined;
  /**
   * What the coach recommends: a day (marked if a usual choice, else offered first) or "at my
   * own pace" (marked).
   */
  recommended?: DayKey | OwnPaceAnswer;
  onDone: (deadline: DayKey | OwnPaceAnswer) => void;
}) {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const [picking, setPicking] = useState(false);
  const [day, setDay] = useState<DayKey>(dayOf(initial) ?? addDays(today, 13));
  const last = addDays(today, MAX_GOAL_DAYS);
  return (
    <View className="gap-3">
      <View className="flex-row flex-wrap gap-2">
        {/* "At my own pace" first: as good a choice as a deadline (C12). */}
        <Chip
          role="button"
          label={
            recommended === OWN_PACE
              ? t('coach.deadlineRecommended', { label: t('coach.answerOwnPace') })
              : t('coach.answerOwnPace')
          }
          selected={false}
          onPress={() => onDone(OWN_PACE)}
        />
        {recommended &&
        recommended !== OWN_PACE &&
        !DEADLINE_PRESETS.some((p) => addDays(today, p.days - 1) === recommended) ? (
          <Chip
            role="button"
            label={t('coach.deadlineRecommended', { label: formatDay(recommended) })}
            selected={false}
            onPress={() => onDone(recommended)}
          />
        ) : null}
        {DEADLINE_PRESETS.map((preset) => {
          const day = addDays(today, preset.days - 1);
          return (
            <Chip
              key={preset.days}
              role="button"
              label={
                day === recommended
                  ? t('coach.deadlineRecommended', { label: t(preset.label) })
                  : t(preset.label)
              }
              selected={false}
              onPress={() => onDone(day)}
            />
          );
        })}
        <Chip
          role="button"
          label={t('coach.pickDate')}
          selected={picking}
          onPress={() => setPicking(true)}
        />
      </View>
      {picking ? (
        <View className="gap-3 rounded-xl bg-surface p-3">
          <View className="flex-row items-center justify-between">
            <Chip
              role="button"
              label="‹"
              selected={false}
              disabled={day <= today}
              onPress={() => setDay(addDays(day, -1))}
              testID="deadline-earlier"
              accessibilityLabel={t('coach.dayEarlier')}
            />
            <Text testID="deadline-picked" className="text-lg font-semibold text-ink">
              {formatDay(day)}
            </Text>
            <Chip
              role="button"
              label="›"
              selected={false}
              disabled={day >= last}
              onPress={() => setDay(addDays(day, 1))}
              testID="deadline-later"
              accessibilityLabel={t('coach.dayLater')}
            />
          </View>
          <ActionButton
            primary
            label={t('coach.useDate', { date: formatDay(day) })}
            onPress={() => onDone(day)}
          />
        </View>
      ) : null}
    </View>
  );
}

export function MinutesPicker({
  recommended,
  noLimit = true,
  onDone,
}: {
  /** The time the plan needs: marked, and added if it is not one of the usual choices. */
  recommended?: number;
  /** Offer "No limit" (not at my own pace, which is paced by the daily time). */
  noLimit?: boolean;
  onDone: (minutes: number | null) => void;
}) {
  const { t } = useTranslation();
  const choices: number[] = MINUTE_CHOICES.filter((m) => m !== null);
  if (recommended !== undefined && !choices.includes(recommended)) choices.push(recommended);
  choices.sort((a, b) => a - b);
  return (
    <View className="flex-row flex-wrap gap-2">
      {[...choices, ...(noLimit ? [null] : [])].map((m) => (
        <Chip
          key={String(m)}
          role="button"
          label={
            m === null
              ? t('goals.noLimit')
              : m === recommended
                ? t('coach.minutesRecommended', { minutes: m })
                : t('goals.minutesOption', { minutes: m })
          }
          selected={false}
          onPress={() => onDone(m)}
        />
      ))}
    </View>
  );
}

export function RemindersPicker({
  initial,
  denied,
  onDone,
}: {
  initial: string[];
  denied: boolean;
  onDone: (times: string[]) => void;
}) {
  const { t } = useTranslation();
  const [times, setTimes] = useState<string[]>(initial);
  const toggle = (time: string) =>
    setTimes(
      times.includes(time)
        ? times.filter((x) => x !== time)
        : times.length < MAX_REMINDER_TIMES
          ? [...times, time].sort()
          : times,
    );
  return (
    <View className="gap-3">
      <View className="flex-row flex-wrap gap-2">
        {[...new Set([...TIME_CHOICES, ...times])].sort().map((time) => (
          <Chip
            key={time}
            role="checkbox"
            label={time}
            selected={times.includes(time)}
            disabled={!times.includes(time) && times.length >= MAX_REMINDER_TIMES}
            onPress={() => toggle(time)}
          />
        ))}
      </View>
      {denied ? (
        <Text testID="coach-reminders-off" className="text-sm text-danger">
          {t('coach.remindersOff')}
        </Text>
      ) : null}
      <View className="flex-row gap-2">
        <View className="flex-1">
          <ActionButton label={t('coach.noReminders')} onPress={() => onDone([])} />
        </View>
        <View className="flex-1">
          <ActionButton
            primary
            label={t('coach.done')}
            disabled={times.length === 0}
            onPress={() => onDone(times)}
          />
        </View>
      </View>
    </View>
  );
}
