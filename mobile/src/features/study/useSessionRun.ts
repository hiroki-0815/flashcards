import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { db } from '@/db/client';
import { newId } from '@/db/ids';
import type { Card } from '@/features/cards/cardRepository';
import { getFinalCheckCards } from '@/features/goals/finalCheckService';
import { getSettings } from '@/features/settings/settingsService';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import { useLiveRead } from '@/db/useLiveRead';
import { now } from '@/lib/clock';

import { elapsedOf, pauseTimer, resumeTimer, startTimer, type SessionTimer } from './sessionTimer';
import { getExtraPracticeCards, getTodayCards } from './dailyPlanService';
import { getStudyCards, type StudyScope } from './studyQueueService';
import {
  endSession,
  findResumableSession,
  loadSession,
  saveSessionProgress,
  saveSessionTime,
  type SessionProgress,
} from './studySessionService';

/**
 * The cards and settings of one session, fixed when it starts (answers and edits elsewhere
 * never reshuffle it): a new session, a resumed one (`resumeId`), extra practice (`extra`), or
 * a goal's final check (`checkPlanId`: every goal card once, no time limit).
 */
export function useSessionRun(
  scope: StudyScope,
  resumeId?: string,
  checkPlanId?: string,
  extra = false,
) {
  const language = useLearningLanguage();
  const [run] = useState((): { cards: Card[]; session: SessionProgress } => {
    if (resumeId) {
      const loaded = loadSession(db, resumeId);
      if (loaded) return loaded;
    }
    const minutes = getSettings(db).sessionMinutes;
    const cards = checkPlanId
      ? getFinalCheckCards(db, language, checkPlanId)
      : extra
        ? getExtraPracticeCards(db, language, now())
        : scope.kind === 'library'
          ? getTodayCards(db, language, now())
          : getStudyCards(db, scope, language, now());
    return {
      cards,
      session: {
        id: newId(),
        language,
        scope: checkPlanId || extra ? { kind: 'library' } : scope,
        // 'due': today's list or a folder; 'all': extra practice.
        mode: extra ? 'all' : 'due',
        purpose: checkPlanId ? 'final-check' : 'study',
        planId: checkPlanId ?? null,
        timeLimitSec: checkPlanId || minutes === null ? null : minutes * 60,
        startedAt: now(),
        cardIds: cards.map((c) => c.id),
        position: 0,
        elapsedMs: 0,
      },
    };
  });
  return run;
}

/** Saving where a session is, so it can resume after an interruption. */
export function useSessionStore() {
  const save = useCallback(
    (session: SessionProgress, finished: boolean) =>
      saveSessionProgress(db, session, finished, now()),
    [],
  );
  const saveTime = useCallback(
    (id: string, elapsedMs: number) => saveSessionTime(db, id, elapsedMs, now()),
    [],
  );
  const end = useCallback((id: string) => endSession(db, id, now()), []);
  return { save, saveTime, end };
}

/**
 * Time spent in the session, counted only while the app is open and `running`. Re-renders
 * every second for the countdown. `onPause` gets the time when the app goes to the background.
 */
export function useSessionClock(
  initialElapsedMs: number,
  running: boolean,
  onPause: (elapsedMs: number) => void,
) {
  const timer = useRef<SessionTimer>(startTimer(initialElapsedMs, now().getTime()));
  const [, setTick] = useState(0);
  const pause = useEffectEvent(() => {
    timer.current = pauseTimer(timer.current, now().getTime());
    onPause(timer.current.elapsedMs);
  });

  useEffect(() => {
    const at = now().getTime();
    timer.current = running ? resumeTimer(timer.current, at) : pauseTimer(timer.current, at);
    if (!running) return;
    const tick = setInterval(() => setTick((n) => n + 1), 1000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') timer.current = resumeTimer(timer.current, now().getTime());
      else pause();
    });
    return () => {
      clearInterval(tick);
      subscription.remove();
    };
  }, [running]);

  return useCallback(() => elapsedOf(timer.current, now().getTime()), []);
}

/** The interrupted session Today offers to continue, if any (live). */
export function useResumableSession() {
  const language = useLearningLanguage();
  const store = useSessionStore();
  const resumable = useLiveRead(
    () => findResumableSession(db, language, now()),
    ['study_sessions', 'cards'],
    language,
  );
  return { resumable, discard: store.end };
}
