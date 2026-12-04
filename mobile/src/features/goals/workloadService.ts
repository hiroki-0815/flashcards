// The workload forecast for a goal (Phase 7B P3): reads cards, progress and pace from the
// database and hands them to the pure forecast. Saves nothing.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { getDesiredRetention } from '@/features/settings/settingsService';
import type { StudyScope } from '@/features/study/studyScope';

import { toDayKey, type DayKey } from './goalPlan';
import { listAnswersSince, listStartedProgress } from './goalRepository';
import { countsFor, getGoal } from './goalService';
import { checkFeasibility, type Feasibility } from './feasibility';
import { estimatePace, forecastWorkload, type WorkloadForecast, type WorkloadInput } from './workload';

/** How far back answers tell the learner's pace. */
const PACE_DAYS = 30;

type GoalShape = { scopes: StudyScope[]; deadline: DayKey; startedOn?: DayKey };

export function workloadInput(db: Db, language: LearningLanguage, goal: GoalShape, now: Date): WorkloadInput {
  const counts = countsFor(db, language, goal.scopes, now);
  const since = new Date(now.getTime() - PACE_DAYS * 86_400_000);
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
    pace: estimatePace(listAnswersSince(db, language, since)),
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
