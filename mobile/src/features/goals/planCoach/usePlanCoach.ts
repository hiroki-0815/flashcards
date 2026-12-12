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
import { useNotificationPermission } from '../useReminders';
import { useGoalActions } from '../useGoals';
import { ForecastCancelled } from '../memorization';
import {
  converse,
  currentAsk,
  currentPlan,
  goalToSave,
  initialState,
  isSendFailure,
  nextWork,
  outdated,
  typingStep,
  draftSummary,
  voiceHidden,
  voiceRequest,
  type Entry,
  type Event,
  type Notes,
} from './planConversation';
import { explainPlan } from './explainPlan';
import { interpretMessage, shownOptions } from './interpretMessage';
import { readOffline, type OfflineValues } from './offlineValues';
import { createPlanCoachEngine } from './planCoachEngine';
import { lineText, saidText } from './planText';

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

  /**
   * An entry as the learner saw it; folder names are replaced with references before anything
   * is sent (interpretMessage.ts), in every turn.
   */
  const renderForAi = useCallback(
    (entry: Entry): string =>
      entry.from === 'coach'
        ? entry.lines.map((line) => lineText(line, t, formatDay, formatPeriod)).join(' ')
        : saidText(entry.said, t, formatDay, placeName),
    [t, formatDay, formatPeriod, placeName],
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

  /** A simply formatted value typed offline: the learner's own, applied as given. */
  const applyOffline = useCallback(
    async (values: OfflineValues, typed: string): Promise<'done'> => {
      if (values.reminders) {
        await chooseTimes(values.reminders, typed);
      } else {
        send({ type: 'values', text: typed, minutes: values.minutes, deadline: values.deadline });
      }
      return 'done';
    },
    [chooseTimes, send],
  );

  /** The conversation now (an AI answer arriving later checks it is still current). */
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  }, [state]);

  /**
   * A typed message (M4.2): online, always read by the AI, whose moves the conversation
   * applies; offline, only a simply formatted value ("15分", "12/20", "7:30"). Returns
   * 'retry' when the text should go back to the box: it never got through, or the learner
   * changed something while it was being read (an answer for an older state never applies).
   */
  const sendText = useCallback(
    async (text: string): Promise<'done' | 'retry' | 'ignored'> => {
      const typed = text.trim();
      if (!step || readingNow.current || !typed) return 'ignored';
      readingNow.current = true;
      setReading(true);
      const sent = state;
      try {
        const ask = currentAsk(state);
        const result = await interpretMessage(supabase, {
          language,
          replyLanguage: i18n.language.startsWith('ja') ? 'ja' : 'en',
          today: engine.today,
          open: step,
          ledger: state.ledger,
          shown: shownOptions(ask?.kind === 'times' ? ask.options.map((o) => o.minutes) : []),
          history: state.entries
            .map((entry) => ({ from: entry.from, text: renderForAi(entry) }))
            .filter((h) => h.text !== ''),
          text: typed,
          folderNames: placeNames,
        });
        // Something the learner did meanwhile is newer than this answer.
        if (outdated(sent, latest.current)) return 'retry';
        if ('notRead' in result) {
          if (result.notRead === 'offline') {
            const values = readOffline(typed, step, engine.today);
            if (values) return await applyOffline(values, typed);
          }
          const failed = isSendFailure(result.notRead);
          send({ type: 'notUnderstood', text: failed ? null : typed, reason: result.notRead });
          return failed ? 'retry' : 'done';
        }
        // Reminder times need notifications: asked before anything is applied.
        const times = result.moves.some(
          (m) => m.kind === 'set' && m.slot === 'reminders' && (m.value as string[]).length > 0,
        );
        if (times && notifications.permission !== 'granted') {
          if ((await notifications.ask()) !== 'granted') {
            send({ type: 'notUnderstood', text: typed, reason: 'remindersOff' });
            return 'done';
          }
        }
        send({ type: 'understood', text: typed, moves: result.moves }, { reply: result.reply });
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
      send,
      notifications,
      applyOffline,
    ],
  );

  // M4.4: a typed turn's answer, put in words by the AI when there is something to explain.
  // Any failure leaves the app's own lines; an answer for an entry no longer waiting is dropped.
  const voice = voiceRequest(state);
  const voiceKey = voice ? String(voice.entryId) : null;
  useEffect(() => {
    // Read from the conversation now (updated by the effect above, which runs first).
    const request = voiceRequest(latest.current);
    if (!voiceKey || !request || String(request.entryId) !== voiceKey) return;
    let live = true;
    const entries = latest.current.entries;
    explainPlan(supabase, {
      replyLanguage: i18n.language.startsWith('ja') ? 'ja' : 'en',
      voice: request,
      history: entries
        .filter((e) => e.id < request.entryId)
        .map((e) => ({ from: e.from, text: renderForAi(e) }))
        .filter((h) => h.text !== ''),
      replaces: request.replaces.map((line) => lineText(line, t, formatDay, formatPeriod)),
      following: request.following.map((line) => lineText(line, t, formatDay, formatPeriod)),
      folderNames: placeNames,
    }).then((text) => {
      if (live) send({ type: 'voiced', entryId: request.entryId, text });
    });
    return () => {
      live = false;
    };
  }, [voiceKey, i18n, renderForAi, t, formatDay, formatPeriod, placeNames, send]);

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
    /** A typed message is being read, or its answer put in words. */
    reading: reading || voice !== null,
    /** The coach entry not shown yet (its answer is being completed), or null. */
    hiddenEntry: voiceHidden(state),
    /** The draft as it stands (M4.5), always in view while the plan is discussed. */
    summary: draftSummary(state),
    pickPlaces,
    chooseTimes,
    confirm,
    saveError,
    placeName,
    notificationsDenied: notifications.permission === 'denied',
  };
}
