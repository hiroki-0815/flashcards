// The workload forecast for a goal (Phase 7B P3): reads cards, progress and pace from the
// database and hands them to the pure forecast. Saves nothing.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { getDesiredRetention } from '@/features/settings/settingsService';

import { startOfLocalDay } from '@/features/study/queue';

import { forecastAdaptive, type AdaptiveForecast } from './adaptivePlan';
import { toDayKey, type DayKey } from './goalPlan';
import { listAnswersSince, listStartedProgress } from './goalRepository';
import {
  cardsOf,
  countsForGoal,
  getGoal,
  previewDailyNew,
  type GoalCards,
  type StudyGoal,
} from './goalService';
import { checkFeasibility, MAX_GOAL_DAYS, type Feasibility } from './feasibility';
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

/** Every started card's progress (all goals and folders: their reviews share the day). */
function startedProgress(db: Db, language: LearningLanguage) {
  return listStartedProgress(db, language).map(
    ({ cardId: _cardId, updatedAt: _updatedAt, ...progress }) => progress,
  );
}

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
  const started = startedProgress(db, language);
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

/**
 * An adaptive goal's plan from now (see adaptivePlan.ts): a year ahead, with today's answers
 * so far counted against today's time. Reads only.
 */
export function forecastAdaptiveGoal(
  db: Db,
  language: LearningLanguage,
  goal: GoalCards & { minutesPerDay: number },
  now: Date = new Date(),
): AdaptiveForecast {
  return forecastAdaptive({
    now,
    started: startedProgress(db, language),
    notStarted: countsForGoal(db, language, goal, now).notStarted,
    answeredToday: listAnswersSince(db, language, startOfLocalDay(now)).length,
    minutesPerDay: goal.minutesPerDay,
    pace: learnerPace(db, language, now),
    retention: getDesiredRetention(db),
    horizon: MAX_GOAL_DAYS,
  });
}

/**
 * An adaptive plan's days as a workload forecast (for the schedule chart and reminders):
 * reviews that wait are part of the days, so nothing is overdue on top.
 */
export function adaptiveAsWorkload(forecast: AdaptiveForecast): WorkloadForecast {
  const days: DayForecast[] = forecast.days.map((d) => ({
    day: d.day,
    newCards: d.newWords,
    reviews: d.reviews,
    answers: d.reviewAnswers,
    minutes: d.minutes,
  }));
  return {
    days,
    totalMinutes: days.reduce((sum, d) => sum + d.minutes, 0),
    busiest: days.reduce<DayForecast | null>(
      (most, d) => (most === null || d.minutes > most.minutes ? d : most),
      null,
    ),
    overdue: { reviews: 0, answers: 0, minutes: 0 },
  };
}

/** A saved goal's forecast: to its deadline, or an adaptive goal's plan. */
export function forecastSavedGoal(
  db: Db,
  language: LearningLanguage,
  goal: StudyGoal,
  now: Date = new Date(),
): WorkloadForecast {
  if (goal.deadline === null) {
    // Adaptive goals always have minutes a day (see StudyGoal.milestoneOn).
    return adaptiveAsWorkload(
      forecastAdaptiveGoal(db, language, { ...goal, minutesPerDay: goal.minutesPerDay ?? 0 }, now),
    );
  }
  return forecastGoal(db, language, { ...goal, deadline: goal.deadline }, now);
}

/** The forecast for the language's active goal, or null without one (or while paused). */
export function getGoalWorkload(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): WorkloadForecast | null {
  const goal = getGoal(db, language);
  return goal?.status === 'active' ? forecastSavedGoal(db, language, goal, now) : null;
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

/**
 * An adaptive plan as the coach's preview (its plan card and facts): today's new words, the
 * busiest day and the days (through the estimate, or the whole year without one). It keeps the
 * minutes by design, so it always fits. Reads only.
 */
export function previewAdaptive(
  db: Db,
  language: LearningLanguage,
  goal: GoalCards & { minutesPerDay: number },
  now: Date = new Date(),
): { preview: GoalPreview; forecast: AdaptiveForecast } {
  const forecast = forecastAdaptiveGoal(db, language, goal, now);
  const end = forecast.allStartedOn
    ? forecast.days.findIndex((d) => d.day === forecast.allStartedOn) + 1
    : forecast.days.length;
  const workload = adaptiveAsWorkload({ ...forecast, days: forecast.days.slice(0, end) });
  const busiestMinutes = workload.busiest?.minutes ?? 0;
  const total = countsForGoal(db, language, goal, now).total;
  return {
    forecast,
    preview: {
      total,
      wordsInPlaces: goal.words ? cardsOf(db, language, goal.scopes).length : total,
      dailyNew: forecast.days[0]?.newWords ?? 0,
      busiestMinutes,
      overdue: { reviews: 0, minutes: 0 },
      feasibility: { fits: true, busiestMinutes },
      days: workload.days,
    },
  };
}
