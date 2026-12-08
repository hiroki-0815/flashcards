// Study Coach (C3): runs the conversation (coachState.ts) against the real planning engine, and
// saves the plan only when the learner confirms it.
import { DEFAULT_TARGET } from '../memorization';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { db } from '@/db/client';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import { now } from '@/lib/clock';
import { isAppError, type AppErrorCode } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

import { useFormatDay } from '../components/useFormatDay';
import { useGoalActions } from '../useGoals';
import { useNotificationPermission } from '../useReminders';
import { createCoachEngine } from './coachEngine';
import { draftScopes, LIBRARY_PLACE } from './coachPlaces';
import {
  coachStep,
  currentAsk,
  initialCoachState,
  isSendFailure,
  OWN_PACE,
  type CoachEntry,
  type CoachEvent,
  type CoachOption,
} from './coachState';
import { answerLabel, coachText } from './coachText';
import {
  fillReply,
  stepOf,
  turnDraft,
  turnFacts,
  turnHistory,
  turnOptions,
  type TurnFact,
} from './coachTurn';
import { askingFor, mentionsFolders, readTyped } from './interpretTyped';

/** Folder names never go to the AI: in the history they read as this. */
export const FOLDERS_HIDDEN = '[chosen folders]';

const COMMAND_EVENT = { back: 'back', restart: 'restartAsk', recommend: 'recommend' } as const;

export function useStudyCoach() {
  const language = useLearningLanguage();
  const { t, i18n } = useTranslation();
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
    (event: CoachEvent) =>
      setState((current) =>
        coachStep(
          current,
          // "I don't know": the engine's starter plans, in case the coach can't work out a time.
          event.type === 'recommend' && !event.options
            ? { ...event, options: engine.optionsOf(current.answers) }
            : event,
          engine.factsOf,
        ),
      ),
    [engine],
  );
  const formatDay = useFormatDay();
  const placeNames = useMemo(
    () => engine.places.filter((p) => p.id !== LIBRARY_PLACE).map((p) => p.name),
    [engine],
  );

  /**
   * An entry as the AI sees it in the history: the coach's words, or what the learner typed or
   * tapped, with folder names left out (FOLDERS_HIDDEN) and texts naming a folder dropped.
   */
  const renderForAi = useCallback(
    (entry: CoachEntry): string | null => {
      if (entry.from === 'coach') {
        return entry.lines
          .map((line) =>
            coachText(
              line.params?.name !== undefined
                ? { ...line, params: { ...line.params, name: FOLDERS_HIDDEN } }
                : line,
              t,
              formatDay,
            ),
          )
          .join(' ');
      }
      if (entry.text !== null) return mentionsFolders(entry.text, placeNames) ? null : entry.text;
      return answerLabel(entry.change, t, formatDay, () => FOLDERS_HIDDEN);
    },
    [t, formatDay, placeNames],
  );

  /** Fills the AI's {{fact id}} with the engine's numbers, in the app's formats. */
  const fill = useCallback(
    (reply: string | null | undefined, facts: TurnFact[]) =>
      reply
        ? fillReply(reply, facts, {
            day: formatDay,
            minutes: (count) => t('coach.factMinutes', { count }),
            words: (count) => t('coach.factWords', { count }),
            percent: (value) => t('coach.factPercent', { value }),
            times: (times) => times.join(t('coach.listSeparator')),
          })
        : null,
    [t, formatDay],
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
        // The context for the AI (v5): as the conversation is now; nothing private.
        const { answers } = state;
        const options = engine.optionsOf(answers);
        const facts = turnFacts(answers, engine.factsOf(answers), options);
        const step = stepOf(currentAsk(state));
        if (!step) return 'ignored';
        const result = await readTyped(supabase, {
          language,
          replyLanguage: i18n.language.startsWith('ja') ? 'ja' : 'en',
          today: engine.today,
          asking,
          text,
          placeNames,
          context: {
            step,
            draft: turnDraft(answers),
            facts,
            options: turnOptions(options),
            preferences: state.preferences,
            history: turnHistory(state.entries, renderForAi),
          },
        });
        const typed = text.trim();
        const notes = { reply: fill(result.reply, facts), remember: result.remember ?? [] };
        if ('command' in result) {
          const type = COMMAND_EVENT[result.command];
          send({ type, text: typed, ...notes });
          return 'done';
        }
        if ('question' in result) {
          send({ type: 'question', topic: result.question, text: typed, ...notes });
          return 'done';
        }
        if ('whatIf' in result) {
          send({
            type: 'whatIf',
            change: result.whatIf,
            text: typed,
            clarify: result.clarify,
            ...notes,
          });
          return 'done';
        }
        if ('offer' in result) {
          // Only the engine's own plans, as they were sent.
          const picked = result.offer
            .map((id) => options.find((o) => o.id === id))
            .filter((o): o is CoachOption => o !== undefined);
          send({
            type: 'offer',
            options: picked,
            recommended: result.recommended,
            complete: result.complete,
            text: typed,
            ...notes,
          });
          return 'done';
        }
        if ('ask' in result) {
          send({ type: 'ask', slot: result.ask, text: typed, ...notes });
          return 'done';
        }
        if ('say' in result) {
          if (!notes.reply) {
            send({ type: 'notUnderstood', text: typed, reason: 'unclear' });
            return 'done';
          }
          send({ type: 'say', text: typed, ...notes });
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
        send({ type: 'answer', change, text: typed, ...notes });
        return 'done';
      } finally {
        readingNow.current = false;
        setReading(false);
      }
    },
    [asking, language, i18n, engine, state, notifications, send, placeNames, renderForAi, fill],
  );

  /** A starter plan chosen (a tap): applied to the draft, never saved without "Start this plan". */
  const acceptOffer = useCallback(
    (id: string) => {
      if (readingNow.current) return;
      send({ type: 'offerPick', id });
    },
    [send],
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
      if (answers.deadline === OWN_PACE) {
        // At my own pace: every word of the places, no day chosen, with the estimate shown.
        const own = engine.planOf(answers)?.ownPace;
        if (!own) return; // no daily time yet: nothing to save
        save({
          scopes: draftScopes(answers.placeIds),
          words: null,
          adaptive: true,
          milestoneOn: null,
          deadline: own.finishOn,
          minutesPerDay: own.minutes,
          reminderTimes: answers.reminderTimes ?? [],
          finalCheck: false,
          coverageTarget: answers.coverageTarget ?? DEFAULT_TARGET,
        });
        setSaveError(null);
        send({ type: 'confirmed' });
        return;
      }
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
        coverageTarget: answers.coverageTarget ?? DEFAULT_TARGET,
      });
      setSaveError(null);
      send({ type: 'confirmed' });
    } catch (e) {
      if (!isAppError(e)) throw e;
      setSaveError(e.code);
    }
  }, [state, engine, save, send]);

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
    acceptOffer,
    confirm,
    saveError,
    notificationsDenied: notifications.permission === 'denied',
  };
}
