// The memorization outlook for a screen (M3): worked out off the critical path (in pieces, see
// forecastMemorizationAsync), reused while nothing it depends on changed (forecastCache.ts),
// cancelled when its inputs change or the screen goes away, and worked out again after the
// learner studies, once things are quiet and the screen is in front again.
import { addDatabaseChangeListener } from 'expo-sqlite';
import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';

import { db } from '@/db/client';
import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import type { StudyScope } from '@/features/study/studyScope';
import { now } from '@/lib/clock';

import { latestOnly } from './forecastCache';
import type { DayKey } from './goalPlan';
import type { GoalProgress } from './goalService';
import { ForecastCancelled, type NewWordRule, type Target } from './memorization';
import type { Outlook } from './memorizationOutlook';
import { goalOutlook } from './memorizationService';

export type OutlookRequest = {
  scopes: StudyScope[];
  /** A goal's chosen words, or null for every word of the places. */
  words: string[] | null;
  minutesPerDay: number | null;
  /** The day to judge (an ordinary goal's deadline); null for a goal without one. */
  deadline: DayKey | null;
  target: Target;
  /** A saved deadline goal's rule (Today runs it), or left out: the check chooses one. */
  newWords?: NewWordRule | null;
  /** An all-word goal (P4b): the same plan as the coach's. */
  allWords?: boolean;
};

export type OutlookState =
  /** Being worked out; `previous`: the last result (shown, marked as updating). */
  | { status: 'loading'; previous: Outlook | null }
  | { status: 'ready'; outlook: Outlook }
  /** It could not be worked out (an unexpected error; the plan itself still works). */
  | { status: 'failed' };

/** What changes the outlook: cards, answers, folders, the memory target. */
const TABLES = ['cards', 'review_states', 'review_logs', 'folders', 'app_settings'];
/** How long changes must settle before working it out again (an answer every few seconds). */
const QUIET_MS = 1500;
/**
 * How long the inputs must stay the same before starting (a learner tapping "+1 day" a few
 * times, or moving between choices, starts one computation, not one per tap).
 */
export const SETTLE_MS = 250;

/** The last result: for which request and revision it was worked out. */
type Done = { key: string; revision: number; result: Outlook | 'failed' };

/** The outlook for `request` (null: none wanted, e.g. no places chosen yet). */
export function useMemorizationOutlook(request: OutlookRequest | null): OutlookState {
  const language = useLearningLanguage();
  const focused = useIsFocused();
  const [revision, setRevision] = useState(0);
  const key = request === null ? null : `${language}|${JSON.stringify(request)}`;
  const [done, setDone] = useState<Done | null>(null);

  // Studying (or editing cards) changes the outlook: work it out again once things are quiet.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const subscription = addDatabaseChangeListener(({ tableName }) => {
      if (!TABLES.includes(tableName)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setRevision((r) => r + 1), QUIET_MS);
    });
    return () => {
      subscription.remove();
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (key === null || request === null || !focused) return;
    const latest = latestOnly();
    const signal = latest.next();
    const start = setTimeout(() => {
      goalOutlook(db, language, request, request.target, { now: now(), signal }).then(
        (outlook) => {
          if (!signal.aborted) setDone({ key, revision, result: outlook });
        },
        (error: unknown) => {
          if (error instanceof ForecastCancelled || signal.aborted) return;
          setDone({ key, revision, result: 'failed' });
        },
      );
    }, SETTLE_MS);
    return () => {
      clearTimeout(start);
      latest.cancel();
    };
    // `request` is captured through `key` (its JSON).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, language, focused, revision]);

  const previous = done && done.result !== 'failed' ? done.result : null;
  if (key === null) return { status: 'loading', previous: null };
  // Not worked out for these inputs yet (or since the learner studied): the last result stays,
  // marked as updating.
  if (!done || done.key !== key || done.revision !== revision) {
    return { status: 'loading', previous };
  }
  return done.result === 'failed'
    ? { status: 'failed' }
    : { status: 'ready', outlook: done.result };
}

/** The saved goal's outlook while it is being learned (not paused, ended or without places). */
export function useSavedGoalOutlook(progress: GoalProgress | null): OutlookState {
  const goal = progress?.goal;
  // An all-word goal past its deadline keeps going (P4b), and so does its outlook.
  const learning =
    goal &&
    progress &&
    goal.status === 'active' &&
    progress.plan.status !== 'ended' &&
    !progress.placesGone;
  return useMemorizationOutlook(
    learning
      ? {
          scopes: goal.scopes,
          words: goal.words,
          minutesPerDay: goal.minutesPerDay,
          // An adaptive goal has no deadline to judge (its date is an estimate).
          deadline: goal.adaptive ? null : goal.deadline,
          target: goal.coverageTarget,
          newWords: goal.newWords,
          allWords: goal.allWords,
        }
      : null,
  );
}
