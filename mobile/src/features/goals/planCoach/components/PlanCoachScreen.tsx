// Study Coach, words first (P4): one conversation that leads to a plan. Pick the words; the
// coach works out the plan and says it in plain words; accept it or adjust the daily time (a
// deadline only when asked for); reminders; the plan card; start. Answers can also be typed.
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

import { Chip } from '@/components/ui/Chip';
import { studyInstead } from '@/features/study/studyLinks';
import { useHeaderHeight } from '@/lib/headerHeight';
import colors from '@/theme/colors';

import { useFormatDay } from '../../components/useFormatDay';
import { shouldFollowNewest } from '../../coach/chatScroll';
import { revealSteps } from '../../coach/coachPacing';
import { draftScopes } from '../../coach/coachPlaces';
import { ActionButton, PlacePicker, RemindersPicker } from '../../coach/components/CoachOptions';
import { SlideIn } from '../../coach/components/SlideIn';
import { TypingBubble } from '../../coach/components/TypingBubble';
import { useReveal } from '../../coach/useReveal';
import { DEADLINE_PRESETS } from '../../goalChoices';
import { addDays, type DayKey } from '../../goalPlan';
import { MAX_GOAL_DAYS } from '../../feasibility';
import type { Ask, Entry, ProposalOption, typingStep } from '../planConversation';
import { messageParts } from '../messageParts';
import { lineText, saidText } from '../planText';
import { usePlanCoach } from '../usePlanCoach';
import { CoachDatesCard } from './CoachDatesCard';
import { DraftSummary } from './DraftSummary';
import { PlanCoachCard } from './PlanCoachCard';

const PLACEHOLDER = {
  plan: 'planCoach.typePlan',
  whatIf: 'planCoach.typePlan',
  minutes: 'planCoach.typeMinutes',
  deadline: 'planCoach.typeDeadline',
  reminders: 'planCoach.typeReminders',
} as const;

export function PlanCoachScreen() {
  const { t, i18n } = useTranslation();
  const formatDay = useFormatDay();
  const coach = usePlanCoach();
  const headerHeight = useHeaderHeight();
  const { state, engine, send, formatPeriod } = coach;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const viewHeight = useRef(0);
  const lastCoach = [...state.entries].reverse().find((e) => e.from === 'coach');
  const canRestart =
    state.stage !== 'saved' && state.draft.placeIds !== null && lastCoach?.ask?.kind !== 'restart';
  const steps = useMemo(
    () =>
      revealSteps(
        state.entries.map((entry) =>
          entry.from === 'learner'
            ? { id: entry.id, from: 'learner' as const }
            : {
                id: entry.id,
                from: 'coach' as const,
                texts: entry.lines.map((line) => lineText(line, t, formatDay, formatPeriod)),
              },
        ),
      ),
    [state.entries, t, formatDay, formatPeriod],
  );
  const reveal = useReveal(steps);
  const wordsName = (state.draft.placeIds ?? [])
    .map(coach.placeName)
    .join(t('planCoach.listSeparator'));

  const proposalLabel = (option: ProposalOption) => {
    switch (option.kind) {
      case 'accept':
        return option.deadline
          ? t('planCoach.optionAcceptDeadline')
          : t('planCoach.optionAccept', { minutes: option.minutes });
      case 'recommended':
        return t('planCoach.optionRecommended', { minutes: option.minutes });
      case 'lessTime':
        return t('planCoach.optionLessTime');
      case 'sooner':
        return t('planCoach.optionSooner');
      case 'deadline':
        return t('planCoach.optionDeadline');
      case 'moreMinutes':
        return t('planCoach.optionMoreMinutes', { minutes: option.minutes });
      case 'laterDay':
        return t('planCoach.optionLaterDay', { date: formatDay(option.day) });
      case 'noDeadline':
        return t('planCoach.optionNoDeadline');
    }
  };
  const chooseProposal = (option: ProposalOption) => {
    switch (option.kind) {
      case 'accept':
        return send({ type: 'accept' });
      case 'recommended':
        return send({ type: 'recommended' });
      case 'lessTime':
        return send({ type: 'lessTime' });
      case 'sooner':
        return send({ type: 'sooner' });
      case 'deadline':
        return send({ type: 'askDeadline' });
      case 'moreMinutes':
        return send({ type: 'minutes', minutes: option.minutes });
      case 'laterDay':
        return send({ type: 'deadline', day: option.day });
      case 'noDeadline':
        return send({ type: 'noDeadline' });
    }
  };

  const options = (ask: Ask) => {
    switch (ask.kind) {
      case 'places':
        return (
          <PlacePicker
            places={engine.places}
            initial={state.draft.placeIds ?? []}
            onDone={coach.pickPlaces}
          />
        );
      case 'addCards':
        return (
          <ActionButton
            primary
            label={t('planCoach.addCard')}
            onPress={() => router.push('/card/new')}
          />
        );
      case 'proposal':
        return (
          <View className="gap-2">
            {ask.options.map((option, i) => (
              <ActionButton
                key={`${option.kind}-${i}`}
                primary={i === 0}
                testID={`plan-option-${option.kind}`}
                label={proposalLabel(option)}
                onPress={() => chooseProposal(option)}
              />
            ))}
          </View>
        );
      case 'times':
        return (
          <View className="gap-2">
            {ask.options.map((option) => (
              <ActionButton
                key={option.minutes}
                testID={`plan-time-${option.minutes}`}
                label={t('planCoach.timeOption', { minutes: option.minutes })}
                detail={
                  option.milestones
                    ? // All words: when most words are memorized, and when all are (by month).
                      option.milestones.all
                      ? t(
                          option.milestones.held90
                            ? 'planCoach.timeAllWords'
                            : 'planCoach.timeAllWordsOnly',
                          {
                            d90: option.milestones.held90
                              ? formatDay(option.milestones.held90.likely)
                              : '',
                            period: coach.formatPeriod(option.milestones.all),
                          },
                        )
                      : t('planCoach.timeAllNoDate')
                    : option.reached
                      ? t('planCoach.timeWhen', { date: formatDay(option.reached.likely) })
                      : t('planCoach.timeNoDate')
                }
                onPress={() => send({ type: 'minutes', minutes: option.minutes })}
              />
            ))}
            <ActionButton
              quiet
              testID="plan-time-keep"
              label={t('planCoach.timeKeep', { minutes: ask.current })}
              onPress={() => send({ type: 'minutes', minutes: ask.current })}
            />
          </View>
        );
      case 'deadline':
        return <DayPicker today={engine.today} onDone={(day) => send({ type: 'deadline', day })} />;
      case 'reminders':
        return (
          <RemindersPicker
            initial={state.draft.reminderTimes ?? []}
            denied={coach.notificationsDenied}
            onDone={(times) => void coach.chooseTimes(times)}
          />
        );
      case 'card':
        return coach.plan ? (
          <PlanCoachCard
            result={coach.plan}
            draft={state.draft}
            wordsName={wordsName}
            formatPeriod={coach.formatPeriod}
            onChangeTime={() => send({ type: 'changeTime' })}
            onDeadline={() => send({ type: 'askDeadline' })}
            onNoDeadline={() => send({ type: 'noDeadline' })}
            onReminders={() => send({ type: 'askReminders' })}
            onConfirm={coach.confirm}
          />
        ) : null;
      case 'whatIf':
        return (
          <View className="gap-2">
            <ActionButton
              primary
              testID="whatif-yes"
              label={t('planCoach.whatIfYes')}
              onPress={() => send({ type: 'whatIfYes' })}
            />
            <ActionButton
              testID="whatif-no"
              label={t('planCoach.whatIfNo')}
              onPress={() => send({ type: 'whatIfNo' })}
            />
          </View>
        );
      case 'restart':
        return (
          <View className="gap-2">
            <ActionButton
              primary
              testID="restart-yes"
              label={t('planCoach.restartYes')}
              onPress={() => send({ type: 'restart' })}
            />
            <ActionButton
              testID="restart-no"
              label={t('planCoach.restartNo')}
              onPress={() => send({ type: 'restartCancel' })}
            />
          </View>
        );
      case 'retry':
        return (
          <ActionButton
            primary
            testID="plan-retry"
            label={t('planCoach.retry')}
            onPress={() => send({ type: 'retry' })}
          />
        );
      case 'saved': {
        const scopes = draftScopes(state.draft.placeIds ?? []);
        return (
          <View className="gap-2">
            <ActionButton
              primary
              label={t('planCoach.startStudying')}
              onPress={() => studyInstead(scopes.length === 1 ? scopes[0] : { kind: 'library' })}
            />
            <ActionButton label={t('planCoach.later')} onPress={() => router.back()} />
          </View>
        );
      }
    }
  };

  const renderEntry = (entry: Entry) => {
    if (entry.from === 'learner') {
      return (
        <SlideIn key={entry.id} className="items-end">
          <View testID="coach-answer" className="max-w-[85%] rounded-2xl bg-ink px-4 py-2.5">
            <Text className="text-base text-surface">
              {saidText(entry.said, t, formatDay, coach.placeName)}
            </Text>
          </View>
        </SlideIn>
      );
    }
    // Completed out of sight first (M4.4): nothing shown is replaced afterwards.
    if (entry.id === coach.hiddenEntry) return null;
    const lines = entry.lines.slice(0, reveal.linesOf(entry.id));
    // The options come once the coach has finished speaking, and wait while a typed message
    // is read (so two answers can't cross).
    const active =
      entry === lastCoach &&
      entry.ask !== null &&
      !state.pending &&
      !coach.reading &&
      lines.length === entry.lines.length;
    return (
      <View key={entry.id} testID="coach-message" className="gap-1.5">
        {messageParts(lines).map((part) =>
          // The recommendation, the plan's dates as a card, the notes, then the other option:
          // each its own bubble (a part's sentences read as a paragraph).
          part.kind === 'dates' ? (
            <SlideIn key="dates">
              <CoachDatesCard card={part.card} formatPeriod={coach.formatPeriod} />
            </SlideIn>
          ) : (
            <SlideIn
              key={part.kind}
              className={`max-w-[90%] self-start rounded-2xl px-4 py-3 ${
                part.kind === 'notes' ? 'border border-line bg-field' : 'bg-surface'
              }`}
            >
              <Text
                testID={`coach-part-${part.kind}`}
                className={
                  part.kind === 'notes'
                    ? 'text-sm leading-5 text-inkMuted'
                    : 'text-base leading-6 text-ink'
                }
              >
                {part.lines
                  .map((line) => lineText(line, t, formatDay, coach.formatPeriod))
                  .join(i18n.language.startsWith('ja') ? '' : ' ')}
              </Text>
            </SlideIn>
          ),
        )}
        {active ? (
          <SlideIn className="pt-1.5">
            <View testID={`coach-step-${entry.ask!.kind}`}>{options(entry.ask!)}</View>
          </SlideIn>
        ) : null}
      </View>
    );
  };

  const allShown = !reveal.typing;
  return (
    <>
      <Stack.Screen
        options={{
          title: t('planCoach.title'),
          headerRight: canRestart
            ? () => (
                <Pressable
                  testID="coach-restart"
                  onPress={() => send({ type: 'restartAsk' })}
                  disabled={coach.reading}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: coach.reading }}
                  hitSlop={8}
                  className={`active:opacity-60 ${coach.reading ? 'opacity-30' : ''}`}
                >
                  <Text className="text-base text-ink">{t('planCoach.startOver')}</Text>
                </Pressable>
              )
            : undefined,
        }}
      />
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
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
            <TypingBubble testID="coach-reading" accessibilityLabel={t('planCoach.reading')} />
          ) : reveal.typing ? (
            <TypingBubble testID="coach-typing" accessibilityLabel={t('planCoach.typing')} />
          ) : state.pending && allShown ? (
            // Working out a plan: what it is working on, and nothing about the plan yet.
            <View testID="coach-working" className="gap-1.5">
              <TypingBubble accessibilityLabel={lineText(state.pending.working, t, formatDay)} />
              <Text className="px-1 text-sm text-inkMuted">
                {lineText(state.pending.working, t, formatDay)}
              </Text>
              {coach.workingMinutes !== null ? (
                // Which daily time is being worked out: the wait reads as progress.
                <Text testID="coach-working-step" className="px-1 text-sm text-inkMuted">
                  {t('planCoach.workingStep', { minutes: coach.workingMinutes })}
                </Text>
              ) : null}
            </View>
          ) : null}
          {coach.saveError ? (
            <Text accessibilityRole="alert" className="text-base text-danger">
              {t(`errors.${coach.saveError}`)}
            </Text>
          ) : null}
        </ScrollView>
        {coach.summary ? (
          <DraftSummary
            summary={coach.summary}
            busy={coach.reading}
            onChangeTime={() => send({ type: 'changeTime' })}
            onChangeDeadline={() => send({ type: 'askDeadline' })}
          />
        ) : null}
        {coach.typing ? (
          <TypeBar step={coach.typing} busy={coach.reading} onSend={coach.sendText} />
        ) : null}
      </KeyboardAvoidingView>
    </>
  );
}

/** A deadline: a usual choice, or any day up to a year ahead. */
function DayPicker({ today, onDone }: { today: DayKey; onDone: (day: DayKey) => void }) {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const [picking, setPicking] = useState(false);
  const [day, setDay] = useState<DayKey>(addDays(today, 13));
  const last = addDays(today, MAX_GOAL_DAYS);
  return (
    <View className="gap-3">
      <View className="flex-row flex-wrap gap-2">
        {DEADLINE_PRESETS.map((preset) => (
          <Chip
            key={preset.days}
            role="button"
            testID={`deadline-preset-${preset.days}`}
            label={t(preset.label)}
            selected={false}
            onPress={() => onDone(addDays(today, preset.days - 1))}
          />
        ))}
        <Chip
          role="button"
          testID="deadline-pick"
          label={t('planCoach.pickDate')}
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
              accessibilityLabel={t('planCoach.dayEarlier')}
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
              accessibilityLabel={t('planCoach.dayLater')}
            />
          </View>
          <ActionButton
            primary
            testID="deadline-use"
            label={t('planCoach.useDate', { date: formatDay(day) })}
            onPress={() => onDone(day)}
          />
        </View>
      ) : null}
    </View>
  );
}

/** Type a message instead of tapping: one line, sent with the button or the return key. */
function TypeBar({
  step,
  busy,
  onSend,
}: {
  step: NonNullable<ReturnType<typeof typingStep>>;
  busy: boolean;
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
        placeholder={t(PLACEHOLDER[step])}
        placeholderTextColor={colors.subtle}
        accessibilityLabel={t('planCoach.typeLabel')}
        maxLength={500}
        returnKeyType="send"
        editable={!busy}
        className="flex-1 rounded-full bg-field px-4 py-2.5 text-base text-ink"
      />
      <Pressable
        onPress={send}
        disabled={!canSend}
        accessibilityRole="button"
        accessibilityLabel={t('planCoach.send')}
        accessibilityState={{ disabled: !canSend }}
        className={`h-10 w-10 items-center justify-center rounded-full bg-ink active:opacity-70 ${canSend ? '' : 'opacity-30'}`}
      >
        <Ionicons name="arrow-up" size={20} color={colors.surface} />
      </Pressable>
    </View>
  );
}
