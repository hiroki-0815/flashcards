import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, ScrollView, Switch, Text, View } from 'react-native';

import { Chip } from '@/components/ui/Chip';
import { flattenTree } from '@/features/library/folderTree';
import { useLibraryOverview } from '@/features/library/useFolders';
import type { StudyScope } from '@/features/study/studyScope';
import { now } from '@/lib/clock';
import { isAppError, type AppErrorCode } from '@/lib/errors';
import { goBackOr } from '@/lib/navigation';
import { showToast } from '@/lib/toast';
import colors from '@/theme/colors';

import { DEADLINE_PRESETS, MINUTE_CHOICES, TIME_CHOICES } from '../goalChoices';
import { addDays, daysBetween, toDayKey, type DayKey } from '../goalPlan';
import { MAX_REMINDER_TIMES } from '../reminders';
import { DEFAULT_TARGET, type Target } from '../memorization';
import { useGoalActions, useGoalPreview, useOwnPaceEstimate, useSavedGoal } from '../useGoals';
import { useMemorizationOutlook } from '../useMemorizationOutlook';
import { MemorizationOutlookView, TargetChoice } from './MemorizationOutlookView';
import { useNotificationPermission } from '../useReminders';
import { useFormatDay } from './useFormatDay';

const sameScope = (a: StudyScope, b: StudyScope) =>
  a.kind === b.kind && (a.kind === 'library' || a.folderId === (b as typeof a).folderId);

/**
 * Tapping a place: "All cards" stands alone; other places are added or removed (and replace
 * "All cards").
 */
function togglePlace(current: StudyScope[], place: StudyScope): StudyScope[] {
  if (place.kind === 'library') return [place];
  const rest = current.filter((s) => s.kind !== 'library');
  return rest.some((s) => sameScope(s, place))
    ? rest.filter((s) => !sameScope(s, place))
    : [...rest, place];
}

// Full class names so Tailwind keeps them; deeper levels share the last indent.
const INDENT = ['pl-4', 'pl-10', 'pl-16', 'pl-[88px]', 'pl-[112px]'];

function SectionTitle({ children }: { children: string }) {
  return (
    <Text accessibilityRole="header" className="px-1 text-sm font-semibold uppercase text-inkMuted">
      {children}
    </Text>
  );
}

/**
 * Sets or edits the study goal: which cards, by when and how many minutes a day. Shows the
 * daily plan and whether it fits before saving, with achievable alternatives if it doesn't.
 * Works without AI or network.
 */
export function GoalFormScreen() {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const saved = useSavedGoal();
  const { save, end, pause, resume } = useGoalActions();
  const { inboxCount, folders } = useLibraryOverview();
  const today = toDayKey(now());

  const [scopes, setScopes] = useState<StudyScope[]>(() => saved?.scopes ?? [{ kind: 'library' }]);
  // A goal with fewer words keeps them until the learner picks other places or every word.
  const [words, setWords] = useState<string[] | null>(() => saved?.words ?? null);
  const [deadline, setDeadline] = useState<DayKey>(() =>
    saved?.deadline && saved.deadline >= today ? saved.deadline : addDays(today, 13),
  );
  const [minutes, setMinutes] = useState<number | null>(() => saved?.minutesPerDay ?? null);
  /**
   * "At my own pace" (an adaptive goal: no deadline, the plan adjusts within the daily time)
   * or by a deadline. A saved adaptive goal starts at its own pace; the learner can switch.
   */
  // New goals aim at every word (P4b); a goal saved before keeps its target until edited here.
  const allWords = saved ? saved.allWords : true;
  // Flexible ("at my own pace") is the default for new goals, as in the coach (P5).
  const [ownPace, setOwnPace] = useState(() => (saved ? saved.adaptive : true));
  const [finalCheck, setFinalCheck] = useState(() => saved?.finalCheck ?? false);
  const [target, setTarget] = useState<Target>(() =>
    allWords ? 1 : (saved?.coverageTarget ?? DEFAULT_TARGET),
  );
  const [times, setTimes] = useState<string[]>(() => saved?.reminderTimes ?? []);
  const notifications = useNotificationPermission();
  const timeChoices = [...new Set([...TIME_CHOICES, ...times])].sort();

  /** Adds or removes a time; asks for notifications the first time one is added. */
  const toggleTime = async (time: string) => {
    if (times.includes(time)) {
      setTimes(times.filter((t) => t !== time));
      return;
    }
    if (times.length >= MAX_REMINDER_TIMES) return;
    const allowed =
      notifications.permission === 'granted' || (await notifications.ask()) === 'granted';
    if (allowed) setTimes([...times, time].sort());
  };
  const [error, setError] = useState<AppErrorCode | null>(null);
  const preview = useGoalPreview(scopes, deadline, minutes, words);
  // At its own pace a goal has no deadline or final check: its plan adjusts itself, always
  // within its minutes (so it needs a daily time).
  const adaptive = ownPace;
  // A journey (adaptive with a chosen day) keeps its day while its places stay the same.
  // The adaptive forecast for these words and minutes (a journey's fixed words too; it keeps
  // its chosen day while its places stay the same).
  const estimate = useOwnPaceEstimate(scopes, minutes, words, ownPace && !allWords);
  const days = daysBetween(today, deadline) + 1;
  const outlook = useMemorizationOutlook(
    scopes.length > 0
      ? {
          scopes,
          words,
          minutesPerDay: minutes,
          deadline: adaptive ? null : deadline,
          target,
          allWords,
        }
      : null,
  );

  const minuteChoices: (number | null)[] = (
    minutes === null || (MINUTE_CHOICES as readonly (number | null)[]).includes(minutes)
      ? [...MINUTE_CHOICES]
      : [...MINUTE_CHOICES, minutes].sort((a, b) => (a ?? 0) - (b ?? 0))
  )
    // An all-word goal: no choice is "recommended" (the plan's time, as in the coach); an older
    // goal at its own pace needs a daily time.
    .filter((choice) => allWords || !adaptive || choice !== null);
  // The daily time an all-word goal is saved with: the learner's, or the plan's recommendation.
  const planMinutes =
    outlook.status === 'ready' ? (outlook.outlook.allWords?.minutes ?? null) : null;
  const savedMinutes = allWords && minutes === null ? planMinutes : minutes;
  // An all-word goal waits while its plan is worked out (the time it saves comes from it);
  // anything else (no cards, no places) is the save's own message.
  const needsMinutes = allWords
    ? scopes.length > 0 && outlook.status === 'loading'
    : ownPace && minutes === null;

  const places: {
    scope: StudyScope;
    name: string;
    count: number;
    depth: number;
    icon: 'albums-outline' | 'file-tray-outline' | 'folder-outline';
  }[] = [
    {
      scope: { kind: 'library' },
      name: t('goals.allCards'),
      count: inboxCount + folders.reduce((sum, f) => sum + f.cardCount, 0),
      depth: 0,
      icon: 'albums-outline',
    },
    {
      scope: { kind: 'folder', folderId: null },
      name: t('library.inboxTitle'),
      count: inboxCount,
      depth: 0,
      icon: 'file-tray-outline',
    },
    ...flattenTree(folders).map((f) => ({
      scope: { kind: 'folder', folderId: f.id } as StudyScope,
      name: f.name,
      count: f.cardCount,
      depth: f.depth,
      icon: 'folder-outline' as const,
    })),
  ];

  const change = (fn: () => void) => {
    fn();
    setError(null);
  };

  const submit = () => {
    try {
      if (allWords) {
        // As the coach saves (P5): flexible, no deadline, new words as they fit; or by a date,
        // new words at the plan's own pace (what the all-word deadline check simulated).
        save({
          scopes,
          words,
          adaptive: ownPace,
          milestoneOn: null,
          deadline: ownPace ? null : deadline,
          minutesPerDay: savedMinutes,
          finalCheck: ownPace ? false : finalCheck,
          reminderTimes: times,
          coverageTarget: 1,
          allWords: true,
          ...(ownPace ? {} : { newWords: { kind: 'ownPace' as const } }),
        });
        showToast(t('goals.saved'));
        goBackOr('/');
        return;
      }
      save({
        scopes,
        words,
        // At its own pace: no deadline, the estimate (a journey keeps its saved one). By a
        // deadline: an ordinary goal, even if it was adaptive before (progress is kept).
        adaptive: ownPace,
        ...(ownPace ? {} : { milestoneOn: null }),
        deadline: ownPace ? (estimate ?? null) : deadline,
        minutesPerDay: minutes,
        finalCheck: adaptive ? false : finalCheck,
        reminderTimes: times,
        coverageTarget: target,
        allWords,
      });
      showToast(t('goals.saved'));
      goBackOr('/');
    } catch (e) {
      if (!isAppError(e)) throw e;
      setError(e.code);
    }
  };

  const fit = preview.feasibility;

  return (
    <>
      <Stack.Screen
        options={{
          title: saved ? t('goals.editTitle') : t('goals.newTitle'),
          headerLeft: () => (
            <Pressable onPress={() => goBackOr('/')} hitSlop={12} accessibilityRole="button">
              <Text className="text-base text-ink">{t('common.close')}</Text>
            </Pressable>
          ),
          headerRight: () => (
            // At its own pace a goal needs a daily time: saving waits for one.
            <Pressable
              onPress={submit}
              disabled={needsMinutes}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityState={{ disabled: needsMinutes }}
            >
              <Text
                className={`text-base font-semibold text-ink ${needsMinutes ? 'opacity-30' : ''}`}
              >
                {t('goals.save')}
              </Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView
        className="flex-1 bg-field"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-6 p-4 pb-16"
      >
        {error ? (
          <Text accessibilityRole="alert" className="text-base text-danger">
            {t(`errors.${error}`)}
          </Text>
        ) : null}

        <View className="gap-2">
          <SectionTitle>{t('goals.whatLabel')}</SectionTitle>
          <View className="overflow-hidden rounded-xl bg-surface">
            {places.map((place, i) => {
              const selected = scopes.some((s) => sameScope(s, place.scope));
              return (
                <View
                  key={place.scope.kind === 'library' ? 'all' : (place.scope.folderId ?? 'inbox')}
                >
                  {i > 0 ? <View className="ml-12 h-px bg-line" /> : null}
                  <Pressable
                    testID="goal-place"
                    onPress={() =>
                      change(() => {
                        setScopes((s) => togglePlace(s, place.scope));
                        setWords(null); // other places: every word of them
                      })
                    }
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={place.name}
                    accessibilityHint={t('library.cardCount', { count: place.count })}
                    className={`flex-row items-center gap-3 py-3.5 pr-4 active:bg-field ${INDENT[Math.min(place.depth, INDENT.length - 1)]}`}
                  >
                    <Ionicons name={place.icon} size={22} color={colors.inkMuted} />
                    <Text className="flex-1 text-lg text-ink" numberOfLines={1}>
                      {place.name}
                    </Text>
                    <Text className="text-base text-inkMuted">{place.count}</Text>
                    <Ionicons
                      name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                      size={24}
                      color={selected ? colors.ink : colors.subtle}
                    />
                  </Pressable>
                </View>
              );
            })}
          </View>
          <Text className="px-1 text-sm text-inkMuted">{t('goals.whatHint')}</Text>
        </View>

        <View className="gap-3">
          <SectionTitle>{t('goals.byWhenLabel')}</SectionTitle>
          {/* "At my own pace" first: a goal without a deadline is as good a choice as one with. */}
          {allWords ? (
            // Two modes, as in the coach: flexible (default) or by a date.
            <View className="flex-row gap-2">
              <View className="flex-1">
                <Chip
                  testID="goal-mode-flexible"
                  label={t('goals.modeFlexible')}
                  selected={ownPace}
                  onPress={() => change(() => setOwnPace(true))}
                />
              </View>
              <View className="flex-1">
                <Chip
                  testID="goal-mode-date"
                  label={t('goals.modeByDate')}
                  selected={!ownPace}
                  onPress={() => change(() => setOwnPace(false))}
                />
              </View>
            </View>
          ) : (
            <Chip
              label={t('goals.ownPace')}
              selected={ownPace}
              onPress={() => change(() => setOwnPace(true))}
            />
          )}
          {allWords && ownPace ? null : (
            <View className="flex-row gap-2">
              {DEADLINE_PRESETS.map((preset) => {
                const key = addDays(today, preset.days - 1);
                return (
                  <View key={preset.days} className="flex-1">
                    <Chip
                      label={t(preset.label)}
                      selected={!ownPace && key === deadline}
                      onPress={() =>
                        change(() => {
                          setDeadline(key);
                          setOwnPace(false);
                        })
                      }
                    />
                  </View>
                );
              })}
            </View>
          )}
          {ownPace ? (
            <View testID="goal-adaptive" className="gap-1 rounded-xl bg-surface p-4">
              {allWords ? null : (
                <Text testID="goal-estimate" className="text-base text-ink">
                  {needsMinutes
                    ? t('goals.ownPaceNeedsMinutes')
                    : estimate
                      ? t('goals.estimate', {
                          date: formatDay(estimate!),
                        })
                      : t('goals.estimateLater')}
                </Text>
              )}
              <Text className="text-sm text-inkMuted">
                {t(allWords ? 'goals.flexibleHint' : 'goals.adaptiveHint')}
              </Text>
            </View>
          ) : (
            <View className="flex-row items-center gap-3 rounded-xl bg-surface px-3 py-3">
              <Pressable
                onPress={() => change(() => setDeadline(addDays(deadline, -1)))}
                disabled={deadline <= today}
                accessibilityRole="button"
                accessibilityLabel={t('goals.earlier')}
                accessibilityState={{ disabled: deadline <= today }}
                hitSlop={8}
                className={deadline <= today ? 'opacity-30' : 'active:opacity-50'}
              >
                <Ionicons name="remove-circle-outline" size={30} color={colors.ink} />
              </Pressable>
              <View className="flex-1 items-center">
                <Text testID="goal-deadline" className="text-lg font-semibold text-ink">
                  {t('goals.deadline', { date: formatDay(deadline) })}
                </Text>
                <Text className="text-sm text-inkMuted">
                  {t('goals.daysLeft', { count: days })}
                </Text>
              </View>
              <Pressable
                onPress={() => change(() => setDeadline(addDays(deadline, 1)))}
                accessibilityRole="button"
                accessibilityLabel={t('goals.later')}
                hitSlop={8}
                className="active:opacity-50"
              >
                <Ionicons name="add-circle-outline" size={30} color={colors.ink} />
              </Pressable>
            </View>
          )}
        </View>

        <View className="gap-3">
          <SectionTitle>{t('goals.minutesLabel')}</SectionTitle>
          <View className="flex-row flex-wrap gap-2">
            {minuteChoices.map((choice) => (
              <Chip
                key={choice ?? 'none'}
                label={
                  choice === null && allWords
                    ? planMinutes !== null
                      ? t('goals.recommendedMinutes', { minutes: planMinutes })
                      : t('goals.recommended')
                    : choice === null
                      ? t('goals.noLimit')
                      : t('goals.minutesOption', { minutes: choice })
                }
                selected={choice === minutes}
                onPress={() => change(() => setMinutes(choice))}
              />
            ))}
          </View>
        </View>

        {/* When the words will likely be memorized with these choices (from the engine). */}
        <View testID="form-outlook" className="gap-2 rounded-xl bg-surface p-4">
          <MemorizationOutlookView
            state={outlook}
            onApplyMinutes={(m) => change(() => setMinutes(m))}
            onApplyDay={adaptive ? undefined : (day) => change(() => setDeadline(day))}
            showFirstLearning={!adaptive}
          />
          {/* An all-word goal has no target to choose: 90% and 95% are its milestones. */}
          {allWords ? null : (
            <TargetChoice target={target} onChange={(next) => change(() => setTarget(next))} />
          )}
        </View>

        <View className="gap-3">
          <SectionTitle>{t('goals.remindersLabel')}</SectionTitle>
          <View className="flex-row flex-wrap gap-2">
            {timeChoices.map((time) => (
              <View key={time} testID="reminder-time">
                <Chip
                  label={time}
                  selected={times.includes(time)}
                  onPress={() => void toggleTime(time)}
                />
              </View>
            ))}
          </View>
          {notifications.permission === 'denied' ? (
            <View className="flex-row items-center gap-3 px-1">
              <Text testID="reminders-denied" className="flex-1 text-sm text-danger">
                {t('goals.remindersDenied')}
              </Text>
              <Pressable
                onPress={() => void Linking.openSettings()}
                accessibilityRole="button"
                hitSlop={8}
              >
                <Text className="text-sm font-semibold text-ink">{t('goals.openSettings')}</Text>
              </Pressable>
            </View>
          ) : (
            <Text className="px-1 text-sm text-inkMuted">{t('goals.remindersHint')}</Text>
          )}
        </View>

        {adaptive ? null : (
          <View className="gap-1">
            <View className="flex-row items-center gap-3 rounded-xl bg-surface px-4 py-3">
              <Text className="flex-1 text-lg text-ink">{t('goals.finalCheckLabel')}</Text>
              <Switch
                value={finalCheck}
                onValueChange={setFinalCheck}
                accessibilityLabel={t('goals.finalCheckLabel')}
              />
            </View>
            <Text className="px-1 text-sm text-inkMuted">{t('goals.finalCheckHint')}</Text>
          </View>
        )}

        {words !== null ? (
          <View className="gap-2 rounded-xl bg-surface p-4">
            <Text testID="goal-words" className="text-base text-ink">
              {t('goals.formWords', { count: preview.total, total: preview.wordsInPlaces })}
            </Text>
            <Pressable
              onPress={() => change(() => setWords(null))}
              accessibilityRole="button"
              hitSlop={8}
              className="self-start active:opacity-60"
            >
              <Text className="text-base font-semibold text-ink underline">
                {t('goals.useEveryWord')}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {/* Older goals only: an all-word goal's alternatives come from its plan (above). */}
        {preview.total > 0 && !adaptive && !allWords ? (
          <View testID="goal-preview-box" className="gap-2 rounded-xl bg-surface p-4">
            <Text testID="goal-preview" className="text-base text-ink">
              {preview.dailyNew > 0
                ? t('goals.preview', { count: preview.dailyNew, total: preview.total })
                : t('goals.previewDone')}
            </Text>
            <Text testID="goal-busiest" className="text-base text-ink">
              {t('goals.busiest', { minutes: preview.busiestMinutes })}
            </Text>
            {preview.overdue.reviews > 0 ? (
              <Text testID="goal-overdue" className="text-sm text-inkMuted">
                {t('goals.overdue', {
                  count: preview.overdue.reviews,
                  minutes: preview.overdue.minutes,
                })}
              </Text>
            ) : null}
            {preview.dailyNew > 0 && days >= 5 ? (
              <Text className="text-sm text-inkMuted">{t('goals.previewHint')}</Text>
            ) : null}

            {minutes !== null && fit.fits ? (
              <Text testID="goal-fit" className="text-base font-semibold text-ink">
                {t('goals.fits', { minutes })}
              </Text>
            ) : null}
            {minutes !== null && !fit.fits ? (
              <View className="gap-2">
                <Text testID="goal-fit" className="text-base font-semibold text-danger">
                  {t('goals.notFit', { needed: fit.minutesNeeded, minutes })}
                </Text>
                <Pressable
                  onPress={() => change(() => setMinutes(fit.minutesNeeded))}
                  accessibilityRole="button"
                  className="rounded-lg bg-field px-3 py-2.5 active:opacity-70"
                >
                  <Text className="text-base text-ink">
                    {t('goals.useMinutes', { minutes: fit.minutesNeeded })}
                  </Text>
                </Pressable>
                {fit.earliestDeadline ? (
                  <Pressable
                    onPress={() => change(() => setDeadline(fit.earliestDeadline!))}
                    accessibilityRole="button"
                    className="rounded-lg bg-field px-3 py-2.5 active:opacity-70"
                  >
                    <Text className="text-base text-ink">
                      {t('goals.moveDeadline', { date: formatDay(fit.earliestDeadline) })}
                    </Text>
                  </Pressable>
                ) : null}
                <Text testID="goal-cards-fit" className="text-sm text-inkMuted">
                  {fit.cardsThatFit > 0
                    ? t('goals.cardsFit', { count: fit.cardsThatFit })
                    : t('goals.reviewsFill', { minutes })}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {saved ? (
          <View className="gap-3">
            <Pressable
              onPress={() => {
                if (saved.status === 'paused') resume();
                else pause();
                showToast(saved.status === 'paused' ? t('goals.resumed') : t('goals.pausedToast'));
                goBackOr('/');
              }}
              accessibilityRole="button"
              className="items-center rounded-xl bg-surface py-3.5 active:opacity-70"
            >
              <Text className="text-base text-ink">
                {saved.status === 'paused' ? t('goals.resume') : t('goals.pause')}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                end();
                showToast(t('goals.ended'));
                goBackOr('/');
              }}
              accessibilityRole="button"
              className="items-center rounded-xl bg-surface py-3.5 active:opacity-70"
            >
              <Text className="text-base text-danger">{t('goals.end')}</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </>
  );
}
