// Study Coach (C3): runs the conversation (coachState.ts) against the real planning engine, and
// saves the plan only when the learner confirms it.
import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { db } from '@/db/client';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import { now } from '@/lib/clock';
import { isAppError, type AppErrorCode } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

import { useGoalActions } from '../useGoals';
import { useNotificationPermission } from '../useReminders';
import { createCoachEngine } from './coachEngine';
import { draftScopes, LIBRARY_PLACE } from './coachPlaces';
import {
  coachStep,
  currentAsk,
  initialCoachState,
  isSendFailure,
  type CoachEvent,
} from './coachState';
import { askingFor, readTyped } from './interpretTyped';

const COMMAND_EVENT = { back: 'back', restart: 'restartAsk', recommend: 'recommend' } as const;

export function useStudyCoach() {
  const language = useLearningLanguage();
  const { t } = useTranslation();
  const { save } = useGoalActions();
  const notifications = useNotificationPermission();
  // One engine per conversation: the library as it was when the coach opened.
  const engine = useMemo(
    () =>
      createCoachEngine(db, language, now(), {
        allCards: t('goals.allCards'),
        inbox: t('library.inboxTitle'),
        separator: t('coach.listSeparator'),
      }),
    [language, t],
  );
  const [state, setState] = useState(() =>
    coachStep(initialCoachState(), { type: 'start' }, engine.factsOf),
  );
  const [saveError, setSaveError] = useState<AppErrorCode | null>(null);
  /** A typed answer is being read by the AI: the options wait until it is done. */
  const [reading, setReading] = useState(false);
  /** The same, at once (state updates later): a second send in the same instant is ignored. */
  const readingNow = useRef(false);
  const send = useCallback(
    (event: CoachEvent) => setState((current) => coachStep(current, event, engine.factsOf)),
    [engine],
  );

  /** Reminder times need notifications: asked when the learner picks a time, not before. */
  const chooseTimes = useCallback(
    async (times: string[]) => {
      if (times.length > 0 && notifications.permission !== 'granted') {
        if ((await notifications.ask()) !== 'granted') return false;
      }
      send({ type: 'answer', change: { reminderTimes: times }, text: null });
      return true;
    },
    [notifications, send],
  );

  /** What typing answers now, or null when typing is not offered (folders, after saving). */
  const asking = state.confirmed ? null : askingFor(currentAsk(state));

  /**
   * A typed answer: read on the phone if it can, else by the AI. Reminder times need
   * notifications, as when tapped. Anything not read is said in the conversation; the
   * options stay. Returns 'retry' when the text never got through (offline, no answer in
   * time, AI trouble): the input box gets it back to send again. While it is read nothing
   * else can change the conversation (options and earlier answers wait), so the answer
   * always belongs to the question it was typed for.
   */
  const sendText = useCallback(
    async (text: string): Promise<'done' | 'retry' | 'ignored'> => {
      if (!asking || readingNow.current || !text.trim()) return 'ignored';
      readingNow.current = true;
      setReading(true);
      try {
        const result = await readTyped(supabase, {
          language,
          today: engine.today,
          asking,
          answers: state.answers,
          text,
          placeNames: engine.places.filter((p) => p.id !== LIBRARY_PLACE).map((p) => p.name),
        });
        if ('command' in result) {
          const type = COMMAND_EVENT[result.command];
          send({ type, text: text.trim() });
          return 'done';
        }
        if ('question' in result) {
          send({ type: 'question', topic: result.question, text: text.trim() });
          return 'done';
        }
        if ('whatIf' in result) {
          send({
            type: 'whatIf',
            change: result.whatIf,
            text: text.trim(),
            clarify: result.clarify,
          });
          return 'done';
        }
        if ('notRead' in result) {
          const failed = isSendFailure(result.notRead);
          send({
            type: 'notUnderstood',
            text: failed ? null : text.trim(),
            reason: result.notRead,
          });
          return failed ? 'retry' : 'done';
        }
        const { change } = result;
        if (change.reminderTimes?.length && notifications.permission !== 'granted') {
          if ((await notifications.ask()) !== 'granted') {
            send({ type: 'notUnderstood', text: text.trim(), reason: 'remindersOff' });
            return 'done';
          }
        }
        send({ type: 'answer', change, text: text.trim() });
        return 'done';
      } finally {
        readingNow.current = false;
        setReading(false);
      }
    },
    [asking, language, engine, state.answers, notifications, send],
  );

  /**
   * "Change it" after a what-if: the previewed change becomes an answer (reminder times ask
   * for notifications first, as when tapped).
   */
  const acceptWhatIf = useCallback(async () => {
    const ask = currentAsk(state);
    if (ask?.kind !== 'whatIf' || readingNow.current) return;
    const { change } = ask;
    if (change.reminderTimes?.length && notifications.permission !== 'granted') {
      if ((await notifications.ask()) !== 'granted') {
        send({ type: 'notUnderstood', text: null, reason: 'remindersOff' });
        return;
      }
    }
    send({ type: 'answer', change, text: null });
  }, [state, notifications, send]);

  /** Saves the plan (the only save), then the coach leads to the first session. */
  const confirm = useCallback(() => {
    const { answers } = state;
    if (!answers.placeIds || !answers.deadline) return;
    try {
      save({
        scopes: draftScopes(answers.placeIds),
        // A journey: exactly the words and finish it was shown with; the chosen deadline is
        // its first step. Otherwise every word of the places, by the deadline.
        words: answers.journey?.words ?? null,
        deadline: answers.journey?.finishOn ?? answers.deadline,
        milestoneOn: answers.journey ? answers.deadline : null,
        minutesPerDay: answers.minutes ?? null,
        reminderTimes: answers.reminderTimes ?? [],
        finalCheck: answers.finalCheck,
      });
      setSaveError(null);
      send({ type: 'confirmed' });
    } catch (e) {
      if (!isAppError(e)) throw e;
      setSaveError(e.code);
    }
  }, [state, save, send]);

  return {
    state,
    engine,
    plan: engine.planOf(state.answers),
    send,
    sendText,
    asking,
    reading,
    chooseTimes,
    acceptWhatIf,
    confirm,
    saveError,
    notificationsDenied: notifications.permission === 'denied',
  };
}
