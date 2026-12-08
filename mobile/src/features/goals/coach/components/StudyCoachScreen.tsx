import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import { useMemo, useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';

import { studyInstead } from '@/features/study/studyLinks';
import { useHeaderHeight } from '@/lib/headerHeight';
import colors from '@/theme/colors';

import { useFormatDay } from '../../components/useFormatDay';
import { shouldFollowNewest } from '../chatScroll';
import { revealSteps } from '../coachPacing';
import { draftScopes } from '../coachPlaces';
import { dayOf, OWN_PACE, slotsOf, type CoachAsk, type CoachEntry } from '../coachState';
import { answerLabel, coachText } from '../coachText';
import type { Asking } from '../interpretTyped';
import { useReveal } from '../useReveal';
import { useStudyCoach } from '../useStudyCoach';
import { CoachPlanCard } from './CoachPlanCard';
import {
  ActionButton,
  DeadlinePicker,
  MinutesPicker,
  PlacePicker,
  RemindersPicker,
} from './CoachOptions';
import { SlideIn } from './SlideIn';
import { TypingBubble } from './TypingBubble';

/**
 * The Study Coach: one continuous conversation that leads the learner to a study plan. The
 * coach speaks first and asks one thing at a time with tappable options; any earlier answer
 * can be tapped to change it; answers can also be typed (except folders, which are tap-only);
 * the plan is shown and explained here and saved only with
 * "Start this plan"; then the coach leads to the first session.
 */
/** Names the step the options belong to (coach-step-question-minutes, coach-step-plan…). */
const stepId = (ask: CoachAsk) =>
  `coach-step-${ask.kind}${ask.kind === 'question' ? `-${ask.slot}` : ''}`;

export function StudyCoachScreen() {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const coach = useStudyCoach();
  const headerHeight = useHeaderHeight();
  const { state, engine, plan, send } = coach;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  /** The scroll view's height (measured), to know when the conversation no longer fits. */
  const viewHeight = useRef(0);
  const nameById = new Map(engine.places.map((p) => [p.id, p.name]));
  const placeName = (id: string) => nameById.get(id) ?? '';
  const lastCoach = [...state.entries].reverse().find((e) => e.from === 'coach');
  const canRestart =
    !state.confirmed && state.answers.placeIds !== undefined && lastCoach?.ask?.kind !== 'restart';
  // The coach "types" each line before it appears, like a chat.
  const steps = useMemo(
    () =>
      revealSteps(
        state.entries.map((entry) =>
          entry.from === 'learner'
            ? { id: entry.id, from: 'learner' as const }
            : {
                id: entry.id,
                from: 'coach' as const,
                texts: entry.lines.map((line) => coachText(line, t, formatDay)),
              },
        ),
      ),
    [state.entries, t, formatDay],
  );
  const reveal = useReveal(steps);

  const startStudying = () => {
    const ids = state.answers.placeIds ?? [];
    const scopes = draftScopes(ids);
    studyInstead(scopes.length === 1 ? scopes[0] : { kind: 'library' });
  };

  /** The plan as it is now; `active`: it can be changed and started. */
  const planCard = (active: boolean) =>
    plan ? (
      <CoachPlanCard
        plan={plan}
        answers={state.answers}
        placeName={(state.answers.placeIds ?? []).map(placeName).join(t('coach.listSeparator'))}
        active={active}
        onEdit={(slot) => send({ type: 'edit', slot })}
        onFinalCheck={(on) => send({ type: 'finalCheck', on })}
        onConfirm={coach.confirm}
        onTarget={(target) => send({ type: 'coverageTarget', target })}
        onApplyMinutes={(minutes) => send({ type: 'answer', change: { minutes }, text: null })}
        onApplyDay={(day) => send({ type: 'answer', change: { deadline: day }, text: null })}
      />
    ) : null;

  const options = (ask: CoachAsk) => {
    switch (ask.kind) {
      case 'question':
        switch (ask.slot) {
          case 'places':
            return (
              <PlacePicker
                places={engine.places}
                initial={state.answers.placeIds ?? []}
                onDone={(placeIds) => send({ type: 'answer', change: { placeIds }, text: null })}
              />
            );
          case 'deadline':
            return (
              <DeadlinePicker
                today={engine.today}
                initial={state.answers.deadline}
                recommended={ask.suggested}
                onDone={(deadline) => send({ type: 'answer', change: { deadline }, text: null })}
              />
            );
          case 'minutes':
            return (
              <MinutesPicker
                recommended={ask.recommended}
                // At my own pace the plan is paced by the daily time: no "No limit".
                noLimit={state.answers.deadline !== OWN_PACE}
                onDone={(minutes) => send({ type: 'answer', change: { minutes }, text: null })}
              />
            );
          case 'reminders':
            return (
              <RemindersPicker
                initial={state.answers.reminderTimes ?? []}
                denied={coach.notificationsDenied}
                onDone={(times) => void coach.chooseTimes(times)}
              />
            );
        }
        break;
      case 'fix': {
        // Every word at the learner's pace (recommended), or more time a day; each with its
        // words, daily time and dates.
        const minutes = state.answers.minutes ?? 0;
        const { journey } = ask;
        return (
          <View className="gap-2">
            {journey ? (
              <ActionButton
                primary
                testID="fix-journey"
                label={t('coach.fixJourney', { count: ask.words })}
                detail={
                  journey.finishOn
                    ? t('coach.fixJourneyDetail', {
                        milestone: journey.milestoneWords,
                        date: formatDay(dayOf(state.answers.deadline)!),
                        finish: formatDay(journey.finishOn),
                        minutes,
                      })
                    : t('coach.fixJourneyDetailOpen', {
                        milestone: journey.milestoneWords,
                        date: formatDay(dayOf(state.answers.deadline)!),
                        minutes,
                      })
                }
                onPress={() => send({ type: 'answer', change: { journey }, text: null })}
              />
            ) : null}
            {ask.minutes !== null ? (
              <ActionButton
                primary={!journey}
                testID="fix-minutes"
                label={t('coach.fixMinutes')}
                detail={t('coach.fixDetail', {
                  count: ask.words,
                  minutes: ask.minutes,
                  date: formatDay(dayOf(state.answers.deadline)!),
                })}
                onPress={() =>
                  send({ type: 'answer', change: { minutes: ask.minutes }, text: null })
                }
              />
            ) : null}
            {/* At my own pace: the same time, no deadline (always fits; new words wait). */}
            <ActionButton
              primary={!journey && ask.minutes === null}
              testID="fix-own-pace"
              label={t('coach.fixOwnPace', { minutes })}
              onPress={() => send({ type: 'answer', change: { deadline: OWN_PACE }, text: null })}
            />
            <ActionButton
              quiet={ask.severe}
              testID="fix-keep"
              label={t(ask.severe ? 'coach.keepAnywaySevere' : 'coach.keepAnyway', {
                minutes: state.answers.minutes ?? 0,
              })}
              onPress={() => send({ type: 'keepTight' })}
            />
          </View>
        );
      }
      case 'plan':
        return planCard(!state.confirmed);
      case 'start':
        return (
          <View className="gap-2">
            <ActionButton primary label={t('coach.startStudying')} onPress={startStudying} />
            <ActionButton label={t('coach.later')} onPress={() => router.back()} />
          </View>
        );
      case 'whatIf':
        return (
          <View className="gap-2">
            {/* The plan as it is, to compare with (nothing on it can be changed until the choice). */}
            {ask.resume?.kind === 'plan' ? planCard(false) : null}
            <ActionButton
              primary
              testID="whatif-yes"
              label={t('coach.whatIfYes')}
              onPress={() => void coach.acceptWhatIf()}
            />
            <ActionButton
              testID="whatif-no"
              label={t('coach.whatIfNo')}
              onPress={() => send({ type: 'whatIfKeep' })}
            />
          </View>
        );
      case 'offer':
        // Starter plans from the engine: each with its numbers; the recommended one first and
        // marked. Choosing one only fills in the draft (saved with "Start this plan").
        return (
          <View className="gap-2">
            {[...ask.options]
              .sort((a, b) => Number(b.id === ask.recommended) - Number(a.id === ask.recommended))
              .map((option) => {
                const label =
                  option.change.deadline === OWN_PACE
                    ? t('coach.offerOwnPace', { minutes: option.minutes })
                    : t('coach.offerBy', {
                        date: formatDay(option.finishOn!),
                        minutes: option.minutes,
                      });
                return (
                  <ActionButton
                    key={option.id}
                    primary={option.id === ask.recommended}
                    testID={`offer-${option.id}`}
                    label={
                      option.id === ask.recommended
                        ? t('coach.deadlineRecommended', { label })
                        : label
                    }
                    detail={
                      option.finishOn
                        ? t('coach.offerDetail', {
                            count: option.newToday,
                            finish: formatDay(option.finishOn),
                          })
                        : t('coach.offerDetailOpen')
                    }
                    onPress={() => coach.acceptOffer(option.id)}
                  />
                );
              })}
            <ActionButton
              quiet
              testID="offer-none"
              label={t('coach.offerNone')}
              onPress={() => send({ type: 'offerKeep' })}
            />
          </View>
        );
      case 'restart':
        return (
          <View className="gap-2">
            <ActionButton
              primary
              testID="restart-yes"
              label={t('coach.restartYes')}
              onPress={() => send({ type: 'restart' })}
            />
            <ActionButton
              testID="restart-no"
              label={t('coach.restartNo')}
              onPress={() => send({ type: 'restartCancel' })}
            />
          </View>
        );
      case 'addCards':
        return (
          <ActionButton
            primary
            label={t('coach.addCard')}
            onPress={() => router.push('/card/new')}
          />
        );
    }
    return null;
  };

  const renderEntry = (entry: CoachEntry) => {
    if (entry.from === 'learner') {
      const label = entry.text ?? answerLabel(entry.change, t, formatDay, placeName);
      const slot = slotsOf(entry.change)[0];
      // While a typed answer is read, earlier answers wait too (the reply is for this question).
      const editable = !state.confirmed && !coach.reading && slot !== undefined;
      return (
        <SlideIn key={entry.id} className="items-end">
          <Pressable
            testID="coach-answer"
            disabled={!editable}
            onPress={() => slot && send({ type: 'edit', slot })}
            accessibilityRole="button"
            accessibilityHint={editable ? t('coach.answerHint') : undefined}
            className="max-w-[85%] flex-row items-center gap-2 rounded-2xl bg-ink px-4 py-2.5 active:opacity-70"
          >
            <Text className="shrink text-base text-surface">{label}</Text>
            {editable ? <Ionicons name="pencil-outline" size={13} color={colors.subtle} /> : null}
          </Pressable>
        </SlideIn>
      );
    }
    const lines = entry.lines.slice(0, reveal.linesOf(entry.id));
    // The options come once the coach has finished speaking; while a typed answer is being
    // read they wait (so two answers can't cross).
    const active =
      entry === lastCoach &&
      entry.ask !== null &&
      !coach.reading &&
      lines.length === entry.lines.length;
    return (
      <View key={entry.id} testID="coach-message" className="gap-1.5">
        {lines.map((line, i) => (
          <SlideIn key={i} className="max-w-[90%] self-start rounded-2xl bg-surface px-4 py-3">
            <Text className="text-base leading-6 text-ink">{coachText(line, t, formatDay)}</Text>
          </SlideIn>
        ))}
        {active ? (
          <SlideIn className="pt-1.5">
            <View testID={stepId(entry.ask!)}>{options(entry.ask!)}</View>
          </SlideIn>
        ) : null}
      </View>
    );
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: t('coach.title'),
          // Out of the way, in the header: only once there is something to clear, and not
          // while a typed answer is read (its answer belongs to this conversation).
          headerRight: canRestart
            ? () => (
                <Pressable
                  testID="coach-restart"
                  onPress={() => send({ type: 'restartAsk', text: null })}
                  disabled={coach.reading}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: coach.reading }}
                  hitSlop={8}
                  className={`active:opacity-60 ${coach.reading ? 'opacity-30' : ''}`}
                >
                  <Text className="text-base text-ink">{t('coach.startOver')}</Text>
                </Pressable>
              )
            : undefined,
        }}
      />
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        // The box stays above the keyboard, under the translucent header.
        keyboardVerticalOffset={headerHeight}
      >
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          className="flex-1 bg-field"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerClassName="gap-4 p-4 pb-12"
          onLayout={(e) => {
            viewHeight.current = e.nativeEvent.layout.height;
          }}
          onContentSizeChange={(_, height) => {
            if (shouldFollowNewest(height, viewHeight.current, headerHeight)) {
              scroll.current?.scrollToEnd({ animated: true });
            }
          }}
        >
          {state.entries.map(renderEntry)}
          {coach.reading ? (
            <TypingBubble testID="coach-reading" accessibilityLabel={t('coach.reading')} />
          ) : reveal.typing ? (
            <TypingBubble testID="coach-typing" accessibilityLabel={t('coach.typing')} />
          ) : null}
          {coach.saveError ? (
            <Text accessibilityRole="alert" className="text-base text-danger">
              {t(`errors.${coach.saveError}`)}
            </Text>
          ) : null}
        </ScrollView>
        {coach.asking ? (
          <TypeBar asking={coach.asking} busy={coach.reading} onSend={coach.sendText} />
        ) : null}
      </KeyboardAvoidingView>
    </>
  );
}

const PLACEHOLDER = {
  deadline: 'coach.typeDeadline',
  minutes: 'coach.typeMinutes',
  reminders: 'coach.typeReminders',
  plan: 'coach.typePlan',
} as const;

/** Type an answer instead of tapping: one line, sent with the button or the return key. */
function TypeBar({
  asking,
  busy,
  onSend,
}: {
  asking: Asking;
  busy: boolean;
  /** 'retry': the text did not get through; it comes back to the box to send again. */
  onSend: (text: string) => Promise<'done' | 'retry' | 'ignored'>;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const canSend = !busy && text.trim().length > 0;
  const send = () => {
    if (!canSend) return;
    const typed = text;
    setText('');
    void onSend(typed).then((result) => {
      if (result === 'retry') setText((now) => now || typed);
    });
  };
  return (
    <View className="flex-row items-center gap-2 border-t border-line bg-surface px-3 py-2">
      <TextInput
        testID="coach-input"
        value={text}
        onChangeText={setText}
        onSubmitEditing={send}
        placeholder={t(PLACEHOLDER[asking])}
        placeholderTextColor={colors.subtle}
        accessibilityLabel={t('coach.typeLabel')}
        maxLength={500}
        returnKeyType="send"
        editable={!busy}
        className="flex-1 rounded-full bg-field px-4 py-2.5 text-base text-ink"
      />
      <Pressable
        onPress={send}
        disabled={!canSend}
        accessibilityRole="button"
        accessibilityLabel={t('coach.send')}
        accessibilityState={{ disabled: !canSend }}
        className={`h-10 w-10 items-center justify-center rounded-full bg-ink active:opacity-70 ${canSend ? '' : 'opacity-30'}`}
      >
        <Ionicons name="arrow-up" size={20} color={colors.surface} />
      </Pressable>
    </View>
  );
}
