// Learning journeys (C9): the pure rules. A journey is an ordinary goal whose deadline is the
// app's estimated finish for every word; the day the learner chose stays as its first step.
import { daysBetween, type DayKey } from './goalPlan';

/** The estimated finish moves only by at least this many days (small changes are ignored). */
export const JOURNEY_MOVE_DAYS = 2;

/**
 * Words started by the end of `by`: those started already, plus the new words the forecast
 * brings on each day up to `by`. Taken from the same forecast as the finish, so the first step
 * and the finish never disagree.
 */
export function wordsStartedBy(
  days: readonly { day: DayKey; newCards: number }[],
  by: DayKey,
  startedNow: number,
): number {
  return days.reduce((sum, d) => (d.day <= by ? sum + d.newCards : sum), startedNow);
}

/** Whether a newly estimated finish is far enough from the current one to move it. */
export const finishMoves = (current: DayKey, next: DayKey) =>
  Math.abs(daysBetween(current, next)) >= JOURNEY_MOVE_DAYS;
