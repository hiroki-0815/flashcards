// Adaptive goals (C9; "learning journeys" in the coach): keep every word the learner wanted
// at their daily time. The plan is the adaptive forecast (adaptivePlan.ts): reviews first,
// new words as room allows. The day the learner chose stays as the first step; the estimate
// is the day every word is introduced (or none while it can't be worked out). Once a day the
// plan is worked out again from real progress: today's new words (then fixed for the day) and
// the estimate, which moves earlier or later. Nothing here promises memorization: "started"
// words are introduced (初回学習); "established" words meet the memory criteria (記憶の定着).
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { listCardsFirstStudiedSince } from '@/features/study/studyQueueRepository';
import type { StudyScope } from '@/features/study/studyScope';

import type { AdaptiveForecast } from './adaptivePlan';
import { addDays, fromDayKey, toDayKey, type DayKey } from './goalPlan';
import { updatePlan } from './goalRepository';
import { cardsOf, countsForGoal, getGoal, goalCards, type StudyGoal } from './goalService';
import { finishMoves, wordsStartedBy } from './journey';
import {
  checkGoal,
  forecastAdaptiveGoal,
  previewAdaptive,
  type GoalPreview,
} from './workloadService';

/** A journey the coach offers: every word, the learner's minutes, two steps. */
export type Journey = {
  /** Every word of the places now: the journey's fixed set. */
  words: string[];
  /** Step 1: the learner's day, and about how many words are started by then. */
  milestoneOn: DayKey;
  milestoneWords: number;
  /**
   * Step 2: the estimated day every word is introduced (the saved goal's estimate), or null
   * when none can be worked out within a year (reviews first; the date comes later).
   */
  finishOn: DayKey | null;
  /** The plan (it keeps the minutes). */
  forecast: AdaptiveForecast;
  /** The same plan as the coach shows it. */
  preview: GoalPreview;
};

/** New words of the forecast as the day-by-day list wordsStartedBy reads. */
const newByDay = (forecast: AdaptiveForecast) =>
  forecast.days.map((d) => ({ day: d.day, newCards: d.newWords }));

/**
 * A two-step journey for a goal that does not fit by `milestoneOn` at `minutesPerDay`, or
 * null: it already fits, there is no limit, or no words. Always offered otherwise, also with
 * no estimate within a year. Step 1 and the estimate come from one forecast.
 */
export function planJourney(
  db: Db,
  language: LearningLanguage,
  goal: { scopes: StudyScope[]; milestoneOn: DayKey; minutesPerDay: number | null },
  now: Date = new Date(),
): Journey | null {
  const { minutesPerDay, milestoneOn } = goal;
  if (minutesPerDay === null) return null;
  const words = cardsOf(db, language, goal.scopes).map((row) => row.card.id);
  if (words.length === 0) return null;
  const shape = { scopes: goal.scopes, words, minutesPerDay };
  if (checkGoal(db, language, { ...shape, deadline: milestoneOn }, now).fits) return null;
  const { forecast, preview } = previewAdaptive(db, language, shape, now);
  const counts = countsForGoal(db, language, shape, now);
  return {
    words,
    milestoneOn,
    milestoneWords: wordsStartedBy(
      newByDay(forecast),
      milestoneOn,
      counts.total - counts.notStarted,
    ),
    finishOn: forecast.allStartedOn,
    forecast,
    preview,
  };
}

/** A move of the estimate, for the supportive message. */
export type FinishMove = { from: DayKey; to: DayKey };

/**
 * Works out the active adaptive goal's day, once a day (the first time today's list is read):
 * today's new words, fixed for the rest of the day (across sessions and restarts; words
 * already started today count toward them), and the estimate, moved when it is at least
 * 2 days off, earlier or later. Not again the same day, so nothing changes mid-session;
 * again after midnight, a change of day by time zone, or a saved change to the goal. The
 * chosen day, the words, the minutes and all progress stay. Returns the move, or null.
 */
export function refreshAdaptiveDay(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): FinishMove | null {
  const goal = getGoal(db, language);
  if (goal?.status !== 'active' || !goal.milestoneOn || goal.minutesPerDay === null) return null;
  const today = toDayKey(now);
  if (goal.estimatedOn === today && goal.newWordsToday !== null) return null;
  const counts = countsForGoal(db, language, goal, now);
  const forecast = forecastAdaptiveGoal(
    db,
    language,
    { ...goal, minutesPerDay: goal.minutesPerDay },
    now,
  );
  const newWordsToday = counts.startedToday + (forecast.days[0]?.newWords ?? 0);
  // Every word introduced: the estimate stays the day it happened (no later than today).
  const next =
    counts.notStarted === 0
      ? goal.estimatedFinish !== null && goal.estimatedFinish <= today
        ? goal.estimatedFinish
        : today
      : forecast.allStartedOn;
  const from = goal.estimatedFinish;
  // A move is told only between two estimates, and not on the day the goal was saved.
  const moved =
    goal.estimatedOn !== null && from !== null && next !== null && finishMoves(from, next);
  updatePlan(db, goal.id, {
    deadline: next,
    estimatedOn: today,
    newWordsToday,
    finishMovedFrom: moved ? from : null,
    updatedAt: now,
  });
  return moved ? { from, to: next } : null;
}

/** A journey's steps and memory progress, for the goal details. */
export type JourneyProgress = {
  milestoneOn: DayKey;
  /** The estimated day every word is introduced, or null while none can be worked out. */
  finishOn: DayKey | null;
  /** Words in the journey (deleted words drop out). */
  total: number;
  /** Introduced (studied at least once). */
  started: number;
  /** Memory established now (study/memory.ts). */
  established: number;
  /**
   * Step 1: before the chosen day, about how many words the plan starts by then (from the
   * same forecast as the finish); after it, how many were really started by then.
   */
  milestone: { passed: boolean; words: number };
  /** The estimate moved today: from when (shown on that day). */
  movedFrom: DayKey | null;
};

export function getJourneyProgress(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): JourneyProgress | null {
  const goal = getGoal(db, language);
  if (!goal?.milestoneOn) return null;
  const today = toDayKey(now);
  const counts = countsForGoal(db, language, goal, now);
  const started = counts.total - counts.notStarted;
  const passed = today > goal.milestoneOn;
  return {
    milestoneOn: goal.milestoneOn,
    finishOn: goal.estimatedFinish,
    total: counts.total,
    started,
    established: counts.established,
    milestone: {
      passed,
      words: passed
        ? startedByEndOf(db, language, goal, started, goal.milestoneOn)
        : wordsStartedBy(
            newByDay(
              forecastAdaptiveGoal(
                db,
                language,
                { ...goal, minutesPerDay: goal.minutesPerDay ?? 0 },
                now,
              ),
            ),
            goal.milestoneOn,
            started,
          ),
    },
    movedFrom: goal.finishMovedFrom && goal.estimatedOn === today ? goal.finishMovedFrom : null,
  };
}

/** Of the goal's words started now, those first studied by the end of `day`. */
function startedByEndOf(
  db: Db,
  language: LearningLanguage,
  goal: StudyGoal,
  started: number,
  day: DayKey,
): number {
  const ids = new Set(goalCards(db, language, goal).map((row) => row.card.id));
  const later = listCardsFirstStudiedSince(db, language, fromDayKey(addDays(day, 1))!);
  return started - [...later].filter((id) => ids.has(id)).length;
}
