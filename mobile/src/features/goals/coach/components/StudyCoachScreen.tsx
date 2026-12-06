import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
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
import { draftScopes } from '../coachPlaces';
import { slotsOf, type CoachAsk, type CoachEntry } from '../coachState';
import { answerLabel, coachText } from '../coachText';
import type { Asking } from '../interpretTyped';
import { useStudyCoach } from '../useStudyCoach';
import { CoachPlanCard } from './CoachPlanCard';
import {
  ActionButton,
  DeadlinePicker,
  MinutesPicker,
  PlacePicker,
  RemindersPicker,
} from './CoachOptions';

/**
 * The Study Coach: one continuous conversation that leads the learner to a study plan. The
 * coach speaks first and asks one thing at a time with tappable options; any earlier answer
 * can be tapped to change it; answers can also be typed (except folders, which are tap-only);
 * the plan is shown and explained here and saved only with
 * "Start this plan"; then the coach leads to the first session.
 */
export function StudyCoachScreen() {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const coach = useStudyCoach();
  const headerHeight = useHeaderHeight();
  const { state, engine, plan, send } = coach;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const nameById = new Map(engine.places.map((p) => [p.id, p.name]));
  const placeName = (id: string) => nameById.get(id) ?? '';
  const lastCoach = [...state.entries].reverse().find((e) => e.from === 'coach');

  const startStudying = () => {
    const ids = state.answers.placeIds ?? [];
    const scopes = draftScopes(ids);
    studyInstead(scopes.length === 1 ? scopes[0] : { kind: 'library' });
  };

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
                onDone={(deadline) => send({ type: 'answer', change: { deadline }, text: null })}
              />
            );
          case 'minutes':
            return (
              <MinutesPicker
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
      case 'fix':
        return (
          <View className="gap-2">
            {ask.minutes !== null ? (
              <ActionButton
                primary
                label={t('coach.fixMinutes', { minutes: ask.minutes })}
                onPress={() =>
                  send({ type: 'answer', change: { minutes: ask.minutes }, text: null })
                }
              />
            ) : null}
            {ask.deadline !== null ? (
              <ActionButton
                label={t('coach.fixDeadline', { date: formatDay(ask.deadline) })}
                onPress={() =>
                  send({ type: 'answer', change: { deadline: ask.deadline! }, text: null })
                }
              />
            ) : null}
            <ActionButton
              label={t('coach.keepAnyway', { minutes: state.answers.minutes ?? 0 })}
              onPress={() => send({ type: 'keepTight' })}
            />
          </View>
        );
      case 'plan':
        return plan ? (
          <CoachPlanCard
            plan={plan}
            answers={state.answers}
            placeName={(state.answers.placeIds ?? []).map(placeName).join(t('coach.listSeparator'))}
            active={!state.confirmed}
            onEdit={(slot) => send({ type: 'edit', slot })}
            onFinalCheck={(on) => send({ type: 'finalCheck', on })}
            onConfirm={coach.confirm}
          />
        ) : null;
      case 'start':
        return (
          <View className="gap-2">
            <ActionButton primary label={t('coach.startStudying')} onPress={startStudying} />
            <ActionButton label={t('coach.later')} onPress={() => router.back()} />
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
      const editable = !state.confirmed && slot !== undefined;
      return (
        <View key={entry.id} className="items-end">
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
        </View>
      );
    }
    // While a typed answer is being read, the options wait (so two answers can't cross).
    const active = entry === lastCoach && entry.ask !== null && !coach.reading;
    return (
      <View key={entry.id} className="gap-3">
        <View
          testID="coach-message"
          className="max-w-[90%] gap-1.5 self-start rounded-2xl bg-surface px-4 py-3"
        >
          {entry.lines.map((line, i) => (
            <Text key={i} className="text-base leading-6 text-ink">
              {coachText(line, t, formatDay)}
            </Text>
          ))}
        </View>
        {active ? options(entry.ask!) : null}
      </View>
    );
  };

  return (
    <>
      <Stack.Screen options={{ title: t('coach.title') }} />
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
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
        >
          {state.entries.map(renderEntry)}
          {coach.reading ? (
            <View testID="coach-reading" className="flex-row items-center gap-2 self-start px-2">
              <ActivityIndicator color={colors.inkMuted} />
              <Text className="text-sm text-inkMuted">{t('coach.reading')}</Text>
            </View>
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
  onSend: (text: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const canSend = !busy && text.trim().length > 0;
  const send = () => {
    if (!canSend) return;
    const typed = text;
    setText('');
    void onSend(typed);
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
