// The workload forecast for a goal (Phase 7B P3): reads cards, progress and pace from the
// database and hands them to the pure forecast. Saves nothing.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { getDesiredRetention } from '@/features/settings/settingsService';
import type { StudyScope } from '@/features/study/studyScope';

import { toDayKey, type DayKey } from './goalPlan';
import { listAnswersSince, listStartedProgress } from './goalRepository';
import { countsFor, getGoal } from './goalService';
import { estimatePace, forecastWorkload, type WorkloadForecast } from './workload';

/** How far back answers tell the learner's pace. */
const PACE_DAYS = 30;

/** The forecast for a goal (saved or not): from today to its deadline. */
export function forecastGoal(
  db: Db,
  language: LearningLanguage,
  goal: { scopes: StudyScope[]; deadline: DayKey; startedOn?: DayKey },
  now: Date = new Date(),
): WorkloadForecast {
  const counts = countsFor(db, language, goal.scopes, now);
  const since = new Date(now.getTime() - PACE_DAYS * 86_400_000);
  const started = listStartedProgress(db, language).map(
    ({ cardId: _cardId, updatedAt: _updatedAt, ...progress }) => progress,
  );
  return forecastWorkload({
    now,
    startedOn: goal.startedOn ?? toDayKey(now),
    deadline: goal.deadline,
    notStarted: counts.notStarted,
    startedToday: counts.startedToday,
    started,
    retention: getDesiredRetention(db),
    pace: estimatePace(listAnswersSince(db, language, since)),
  });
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
