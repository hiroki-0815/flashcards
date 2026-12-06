// The workload forecast for a goal (Phase 7B P3): reads cards, progress and pace from the
// database and hands them to the pure forecast. Saves nothing.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { getDesiredRetention } from '@/features/settings/settingsService';

import { toDayKey, type DayKey } from './goalPlan';
import { listAnswersSince, listStartedProgress } from './goalRepository';
import { cardsOf, countsForGoal, getGoal, previewDailyNew, type GoalCards } from './goalService';
import { checkFeasibility, type Feasibility } from './feasibility';
import {
  estimatePace,
  forecastWorkload,
  type DayForecast,
  type Pace,
  type WorkloadForecast,
  type WorkloadInput,
} from './workload';

/** How far back answers tell the learner's pace. */
const PACE_DAYS = 30;

type GoalShape = GoalCards & { deadline: DayKey; startedOn?: DayKey };

/** How fast this learner studies, from the last 30 days of answers. */
export function learnerPace(db: Db, language: LearningLanguage, now: Date): Pace {
  return estimatePace(
    listAnswersSince(db, language, new Date(now.getTime() - PACE_DAYS * 86_400_000)),
  );
}

export function workloadInput(
  db: Db,
  language: LearningLanguage,
  goal: GoalShape,
  now: Date,
): WorkloadInput {
  const counts = countsForGoal(db, language, goal, now);
  const started = listStartedProgress(db, language).map(
    ({ cardId: _cardId, updatedAt: _updatedAt, ...progress }) => progress,
  );
  return {
    now,
    startedOn: goal.startedOn ?? toDayKey(now),
    deadline: goal.deadline,
    notStarted: counts.notStarted,
    startedToday: counts.startedToday,
    started,
    retention: getDesiredRetention(db),
    pace: learnerPace(db, language, now),
  };
}

/** The forecast for a goal (saved or not): from today to its deadline. */
export function forecastGoal(
  db: Db,
  language: LearningLanguage,
  goal: GoalShape,
  now: Date = new Date(),
): WorkloadForecast {
  return forecastWorkload(workloadInput(db, language, goal, now));
}

/**
 * Whether a goal (saved or not) fits `minutesPerDay`, with achievable alternatives if not.
 * A new goal starts today; pass the saved goal's startedOn to judge it as it stands.
 */
export function checkGoal(
  db: Db,
  language: LearningLanguage,
  goal: GoalShape & { minutesPerDay: number | null },
  now: Date = new Date(),
): Feasibility {
  return checkFeasibility(workloadInput(db, language, goal, now), goal.minutesPerDay);
}

/** The forecast for the language's active goal, or null without one (or while paused). */
export function getGoalWorkload(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): WorkloadForecast | null {
  const goal = getGoal(db, language);
  return goal?.status === 'active' ? forecastGoal(db, language, goal, now) : null;
}

/** Everything the goal form shows while the learner fills it in. */
export type GoalPreview = {
  /** Words in the goal: the chosen words, else every card of the places. */
  total: number;
  /** Words in the places ("40 of 100 words": the 100); equals total without chosen words. */
  wordsInPlaces: number;
  /** New cards a day to start. */
  dailyNew: number;
  /** Minutes on the busiest day (the overdue catch-up not included). */
  busiestMinutes: number;
  /** Reviews already overdue: studied first today, on top of the plan. */
  overdue: { reviews: number; minutes: number };
  feasibility: Feasibility;
  /** Each day from today to the deadline (the Study Coach's schedule). */
  days: DayForecast[];
};

/** The form's preview for a goal not yet saved (it starts today). Reads only. */
export function previewGoal(
  db: Db,
  language: LearningLanguage,
  goal: GoalCards & { deadline: DayKey; minutesPerDay: number | null },
  now: Date = new Date(),
): GoalPreview {
  const { total, dailyNew } = previewDailyNew(db, language, goal, now);
  const input = workloadInput(db, language, goal, now);
  const forecast = forecastWorkload(input);
  return {
    total,
    wordsInPlaces: goal.words ? cardsOf(db, language, goal.scopes).length : total,
    dailyNew,
    busiestMinutes: forecast.busiest?.minutes ?? 0,
    overdue: { reviews: forecast.overdue.reviews, minutes: forecast.overdue.minutes },
    feasibility: checkFeasibility(input, goal.minutesPerDay),
    days: forecast.days,
  };
}
