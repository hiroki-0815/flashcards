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
import {
  cardsOf,
  countsForGoal,
  getGoal,
  goalCards,
  ruleForToday,
  type StudyGoal,
} from './goalService';
import { finishMoves, wordsStartedBy } from './journey';
import { todayNewWords } from './memorization';
import { memorizationInput } from './memorizationService';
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

/** A goal learned "At my own pace": every word, the learner's minutes, no chosen day. */
export type OwnPace = Omit<Journey, 'milestoneOn' | 'milestoneWords'>;

/**
 * Every word of the places at `minutesPerDay` in the adaptive plan (reviews first, new words
 * as room allows), with no day chosen; the estimate is null when none can be worked out
 * within a year. null: no words. No date is ever made up for it.
 */
export function planOwnPace(
  db: Db,
  language: LearningLanguage,
  goal: { scopes: StudyScope[]; minutesPerDay: number },
  now: Date = new Date(),
): OwnPace | null {
  const words = cardsOf(db, language, goal.scopes).map((row) => row.card.id);
  if (words.length === 0) return null;
  const shape = { scopes: goal.scopes, words, minutesPerDay: goal.minutesPerDay };
  const { forecast, preview } = previewAdaptive(db, language, shape, now);
  return { words, finishOn: forecast.allStartedOn, forecast, preview };
}

/** A move of the estimate, for the supportive message. */
export type FinishMove = { from: DayKey; to: DayKey };

/**
 * Today's new words for a goal that follows the forecast (an adaptive goal, or a deadline goal
 * saved with its checked rule), worked out once a day and then fixed: the forecast's own first
 * day (`todayNewWords`, the same code every simulated day runs), so what was simulated and
 * approved is what Today asks. An adaptive goal's estimate is moved too; returns the move to
 * tell the learner, or null.
 */
export function refreshAdaptiveDay(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): FinishMove | null {
  const goal = getGoal(db, language);
  if (goal?.status !== 'active') return null;
  const today = toDayKey(now);
  const rule = ruleForToday(goal, today);
  if (rule === null || (goal.adaptive && goal.minutesPerDay === null)) return null;
  if (goal.estimatedOn === today && goal.newWordsToday !== null) return null;
  const counts = countsForGoal(db, language, goal, now);
  const input = memorizationInput(
    db,
    language,
    { scopes: goal.scopes, words: goal.words, minutesPerDay: goal.minutesPerDay },
    now,
    rule,
  );
  const newWordsToday = counts.startedToday + todayNewWords(input);
  if (!goal.adaptive) {
    updatePlan(db, goal.id, { estimatedOn: today, newWordsToday, updatedAt: now });
    return null;
  }
  const forecast = forecastAdaptiveGoal(
    db,
    language,
    { ...goal, minutesPerDay: goal.minutesPerDay! },
    now,
  );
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

/** An adaptive goal's steps and memory progress, for the goal details. */
export type JourneyProgress = {
  /** The chosen day (step 1), or null: learned at its own pace, no day chosen. */
  milestoneOn: DayKey | null;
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
  milestone: { passed: boolean; words: number } | null;
  /** The estimate moved today: from when (shown on that day). */
  movedFrom: DayKey | null;
};

export function getJourneyProgress(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): JourneyProgress | null {
  const goal = getGoal(db, language);
  if (!goal?.adaptive) return null;
  const today = toDayKey(now);
  const counts = countsForGoal(db, language, goal, now);
  const started = counts.total - counts.notStarted;
  const { milestoneOn } = goal;
  return {
    milestoneOn,
    finishOn: goal.estimatedFinish,
    total: counts.total,
    started,
    established: counts.established,
    // No chosen day: no step 1 to show.
    milestone: milestoneOn ? milestoneOf(db, language, goal, milestoneOn, started, now) : null,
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

/** Step 1: words started by the chosen day (forecast before it, counted after it). */
function milestoneOf(
  db: Db,
  language: LearningLanguage,
  goal: StudyGoal,
  milestoneOn: DayKey,
  started: number,
  now: Date,
): { passed: boolean; words: number } {
  const passed = toDayKey(now) > milestoneOn;
  return {
    passed,
    words: passed
      ? startedByEndOf(db, language, goal, started, milestoneOn)
      : wordsStartedBy(
          newByDay(
            forecastAdaptiveGoal(
              db,
              language,
              { ...goal, minutesPerDay: goal.minutesPerDay ?? 0 },
              now,
            ),
          ),
          milestoneOn,
          started,
        ),
  };
}
