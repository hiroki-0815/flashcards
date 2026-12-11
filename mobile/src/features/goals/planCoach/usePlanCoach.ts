// Study Coach, words first (P4): runs the conversation (planConversation.ts) against the real
// planning engine, one plan at a time, and saves the goal only when the learner confirms it.
// A plan no longer needed (the learner changed something meanwhile) is cancelled; nothing
// about a plan is shown before its result is in.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { db } from '@/db/client';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import { getTodayPlan } from '@/features/study/dailyPlanService';
import { now } from '@/lib/clock';
import { isAppError, type AppErrorCode } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

import { useFormatDay } from '../components/useFormatDay';
import { useFormatPeriod } from '../components/useFormatPeriod';
import { draftScopes } from '../coach/coachPlaces';
import { OWN_PACE } from '../coach/coachState';
import { fillReply, MAX_HISTORY, type TurnFact } from '../coach/coachTurn';
import { mentionsFolders, readTyped, type TurnContext } from '../coach/interpretTyped';
import { useNotificationPermission } from '../useReminders';
import { useGoalActions } from '../useGoals';
import { ForecastCancelled } from '../memorization';
import { wordsForTarget } from '../memorizationOutlook';
import {
  converse,
  currentAsk,
  currentPlan,
  goalToSave,
  initialState,
  isSendFailure,
  nextWork,
  typingStep,
  type ConversationState,
  type Entry,
  type Event,
  type Notes,
} from './planConversation';
import { preferenceKinds } from './ledger';
import { createPlanCoachEngine } from './planCoachEngine';
import { readPlanIntent } from './planIntent';
import { lineText, saidText } from './planText';

/** Folder names never go to the AI: in the history they read as this. */
export const FOLDERS_HIDDEN = '[chosen folders]';

/** The plan's numbers the AI may point at (only daily times are filled into its words). */
export function planFacts(state: ConversationState): TurnFact[] {
  const facts: TurnFact[] = [];
  const result = currentPlan(state);
  if (state.selection) {
    facts.push({ id: 'selection.words', kind: 'words', value: state.selection.words });
  }
  if (result) {
    const { plan } = result;
    facts.push(
      { id: 'plan.minutes', kind: 'minutes', value: plan.minutes },
      { id: 'plan.recommendedMinutes', kind: 'minutes', value: plan.recommendedMinutes },
      { id: 'plan.target', kind: 'percent', value: Math.round(plan.target * 100) },
      {
        id: 'plan.targetWords',
        kind: 'words',
        value: wordsForTarget(plan.target, plan.totalWords),
      },
    );
    if (plan.reached) {
      facts.push({ id: 'plan.likely', kind: 'date', value: plan.reached.likely });
      if (plan.reached.late)
        facts.push({ id: 'plan.late', kind: 'date', value: plan.reached.late });
    }
  }
  if (state.draft.deadline)
    facts.push({ id: 'deadline', kind: 'date', value: state.draft.deadline });
  const ask = currentAsk(state);
  if (ask?.kind === 'times') {
    for (const option of ask.options) {
      facts.push({ id: `time-${option.minutes}.minutes`, kind: 'minutes', value: option.minutes });
      if (option.reached) {
        facts.push({
          id: `time-${option.minutes}.likely`,
          kind: 'date',
          value: option.reached.likely,
        });
      }
    }
  }
  return facts;
}

export function usePlanCoach() {
  const language = useLearningLanguage();
  const { t, i18n } = useTranslation();
  const formatDay = useFormatDay();
  const { save } = useGoalActions();
  /** The daily time being worked out now (calculation feedback), or null. */
  const [working, setWorking] = useState<number | null>(null);
  const notifications = useNotificationPermission();
  // One engine per conversation: the library as it was when the coach opened.
  const engine = useMemo(
    () =>
      createPlanCoachEngine(db, language, now(), {
        allCards: t('goals.allCards'),
        inbox: t('library.inboxTitle'),
        separator: t('planCoach.listSeparator'),
      }),
    [language, t],
  );
  const [state, setState] = useState(() =>
    converse(initialState(engine.today, engine.retention), { type: 'start', cards: engine.cards }),
  );
  const send = useCallback(
    (event: Event, notes?: Notes) => setState((current) => converse(current, event, notes)),
    [],
  );
  const [saveError, setSaveError] = useState<AppErrorCode | null>(null);
  /** A typed message is being read: the options wait until it is done. */
  const [reading, setReading] = useState(false);
  const readingNow = useRef(false);

  // The next plan (or explanation) the conversation waits for, one at a time. A change that
  // makes it unneeded cancels it (the cache keeps what was simulated).
  // (As a string, so the same work isn't started again on every render.)
  const work = nextWork(state);
  const workKey = work ? JSON.stringify(work) : null;
  useEffect(() => {
    if (!workKey) return;
    const current = JSON.parse(workKey) as NonNullable<ReturnType<typeof nextWork>>;
    const controller = new AbortController();
    const { request } = current;
    const job =
      current.kind === 'plan'
        ? engine.plan(request, controller.signal, setWorking).then((result) => {
            if (!controller.signal.aborted) send({ type: 'planned', request, result });
          })
        : engine.explain(request, controller.signal).then((explanation) => {
            if (!controller.signal.aborted) send({ type: 'explained', request, explanation });
          });
    job.catch((error: unknown) => {
      if (error instanceof ForecastCancelled || controller.signal.aborted) return;
      send({ type: 'planFailed', request });
    });
    return () => {
      controller.abort();
      setWorking(null);
    };
  }, [workKey, engine, send]);
  const formatPeriod = useFormatPeriod(engine.today);

  const placeNames = useMemo(() => engine.places.map((p) => p.name), [engine]);
  const placeName = useCallback(
    (id: string) => engine.places.find((p) => p.id === id)?.name ?? '',
    [engine],
  );

  /** An entry as the AI sees it: folder names left out. */
  const renderForAi = useCallback(
    (entry: Entry): string | null => {
      if (entry.from === 'coach') {
        return entry.lines
          .map((line) =>
            lineText(
              line.params?.name !== undefined
                ? { ...line, params: { ...line.params, name: FOLDERS_HIDDEN } }
                : line,
              t,
              formatDay,
              formatPeriod,
            ),
          )
          .join(' ');
      }
      if (entry.said.kind === 'places') return FOLDERS_HIDDEN;
      const text = saidText(entry.said, t, formatDay, placeName);
      return entry.said.kind === 'text' && mentionsFolders(text, placeNames) ? null : text;
    },
    [t, formatDay, formatPeriod, placeName, placeNames],
  );

  const pickPlaces = useCallback(
    (placeIds: string[]) =>
      send({ type: 'places', placeIds, selection: engine.selection(placeIds) }),
    [engine, send],
  );

  /** Reminder times need notifications: asked when the learner picks a time, not before. */
  const chooseTimes = useCallback(
    async (times: string[], text?: string) => {
      if (times.length > 0 && notifications.permission !== 'granted') {
        if ((await notifications.ask()) !== 'granted') {
          send({ type: 'notUnderstood', text: text ?? null, reason: 'remindersOff' });
          return;
        }
      }
      send({ type: 'reminders', times, text });
    },
    [notifications, send],
  );

  const step = typingStep(state);

  /**
   * A typed message: read on the phone if it can be, else by the AI, whose facts are the plan's
   * own numbers. 'retry': it never got through (offline, too slow): the box gets it back.
   */
  const sendText = useCallback(
    async (text: string): Promise<'done' | 'retry' | 'ignored'> => {
      const typed = text.trim();
      if (!step || readingNow.current || !typed) return 'ignored';
      // "I have less time", "sooner", "I have an exam": the coach's own options.
      const intent = readPlanIntent(typed);
      if (intent) {
        send({ type: intent, text: typed });
        return 'done';
      }
      readingNow.current = true;
      setReading(true);
      try {
        const facts = planFacts(state);
        const plan = currentPlan(state);
        const context: TurnContext = {
          step: step === 'whatIf' ? 'whatIf' : step,
          draft: {
            foldersChosen: true,
            ...(state.draft.deadline ? { deadline: state.draft.deadline } : {}),
            ...(plan ? { minutes: plan.plan.minutes } : {}),
            ...(state.draft.reminderTimes ? { reminderTimes: state.draft.reminderTimes } : {}),
          },
          facts,
          options: [],
          preferences: preferenceKinds(state.ledger),
          history: state.entries
            .slice(-MAX_HISTORY)
            .map((entry) => ({ from: entry.from, text: renderForAi(entry) }))
            .filter((h): h is { from: 'coach' | 'learner'; text: string } => !!h.text)
            .map((h) => ({ ...h, text: h.text.slice(0, 400) })),
        };
        const result = await readTyped(supabase, {
          language,
          replyLanguage: i18n.language.startsWith('ja') ? 'ja' : 'en',
          today: engine.today,
          asking: step === 'whatIf' ? 'plan' : step,
          text: typed,
          placeNames,
          context,
        });
        const notes: Notes = {
          reply: result.reply
            ? fillReply(result.reply, facts, {
                day: formatDay,
                minutes: (count) => t('coach.factMinutes', { count }),
                words: (count) => t('coach.factWords', { count }),
                percent: (value) => t('coach.factPercent', { value }),
                times: (times) => times.join(t('planCoach.listSeparator')),
              })
            : null,
          remember: result.remember ?? [],
        };
        if ('command' in result) {
          const type =
            result.command === 'back'
              ? 'back'
              : result.command === 'restart'
                ? 'restartAsk'
                : 'recommended';
          send({ type, text: typed }, notes);
        } else if ('question' in result) {
          send({ type: 'question', topic: result.question, text: typed }, notes);
        } else if ('whatIf' in result) {
          const { minutes, deadline, reminderTimes } = result.whatIf;
          if (minutes === undefined && deadline === undefined && reminderTimes) {
            send({ type: 'askReminders', text: typed }, notes);
          } else {
            send(
              {
                type: 'whatIf',
                text: typed,
                minutes,
                deadline: deadline === OWN_PACE ? null : deadline,
                clarify: result.clarify,
              },
              notes,
            );
          }
        } else if ('offer' in result) {
          send({ type: 'recommended', text: typed }, notes);
        } else if ('ask' in result) {
          const type =
            result.ask === 'minutes'
              ? 'changeTime'
              : result.ask === 'deadline'
                ? 'askDeadline'
                : 'askReminders';
          send({ type, text: typed }, notes);
        } else if ('say' in result) {
          if (notes.reply) send({ type: 'say', text: typed }, notes);
          else send({ type: 'notUnderstood', text: typed, reason: 'unclear' });
        } else if ('notRead' in result) {
          const failed = isSendFailure(result.notRead);
          send({ type: 'notUnderstood', text: failed ? null : typed, reason: result.notRead });
          return failed ? 'retry' : 'done';
        } else {
          const { minutes, deadline, reminderTimes } = result.change;
          if (minutes === undefined && deadline === undefined && reminderTimes) {
            await chooseTimes(reminderTimes, typed);
          } else {
            if (reminderTimes?.length && notifications.permission !== 'granted') {
              if ((await notifications.ask()) !== 'granted') {
                send({ type: 'notUnderstood', text: typed, reason: 'remindersOff' });
                return 'done';
              }
            }
            send(
              {
                type: 'values',
                text: typed,
                minutes,
                deadline: deadline === OWN_PACE ? null : deadline,
                reminderTimes,
              },
              notes,
            );
          }
        }
        return 'done';
      } finally {
        readingNow.current = false;
        setReading(false);
      }
    },
    [
      step,
      state,
      language,
      i18n,
      engine,
      placeNames,
      renderForAi,
      formatDay,
      t,
      send,
      chooseTimes,
      notifications,
    ],
  );

  /** Saves the plan as worked out (the only save), then the coach leads to the first session. */
  const confirm = useCallback(() => {
    const goal = goalToSave(state);
    if (!goal || state.pending) return;
    try {
      const scopes = draftScopes(goal.placeIds);
      const common = {
        scopes,
        words: null,
        minutesPerDay: goal.minutes,
        reminderTimes: goal.reminderTimes,
        finalCheck: false,
        coverageTarget: goal.target,
        // All words (P4b): the coach's default; 90% and 95% are milestones on the way.
        allWords: goal.target === 1,
      };
      if (goal.deadline) {
        save({
          ...common,
          deadline: goal.deadline.day,
          adaptive: false,
          milestoneOn: null,
          newWords: goal.deadline.newWords,
        });
      } else {
        // A flexible goal: no deadline; new words as they fit, as the plan was simulated.
        save({ ...common, deadline: null, adaptive: true, milestoneOn: null });
      }
      setSaveError(null);
      const today = getTodayPlan(db, language, now());
      send({
        type: 'confirmed',
        today: { newWords: today.newLeft, reviews: today.reviewsLeft, minutes: today.minutes },
      });
    } catch (e) {
      if (!isAppError(e)) throw e;
      setSaveError(e.code);
    }
  }, [state, save, send, language]);

  return {
    state,
    engine,
    plan: currentPlan(state),
    /** The daily time being worked out while a plan is pending (null: none yet). */
    workingMinutes: state.pending ? working : null,
    formatPeriod,
    send,
    sendText,
    typing: step,
    reading,
    pickPlaces,
    chooseTimes,
    confirm,
    saveError,
    placeName,
    notificationsDenied: notifications.permission === 'denied',
  };
}
