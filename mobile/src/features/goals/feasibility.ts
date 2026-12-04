// Does a goal fit the learner's minutes a day, and if not, what would (Phase 7B P4)? Pure.
// The app never promises results: it shows plain numbers and achievable alternatives, each
// of which is checked with the same forecast before it is offered.
import { addDays, daysBetween, toDayKey, type DayKey } from './goalPlan';
import {
  createWorkloadContext,
  forecastInContext,
  forecastWorkload,
  type WorkloadInput,
} from './workload';

/** Alternatives are searched up to this far ahead. */
export const MAX_GOAL_DAYS = 365;

export type Feasibility =
  | { fits: true; busiestMinutes: number }
  | {
      fits: false;
      busiestMinutes: number;
      /** Minutes a day the goal as set needs. */
      minutesNeeded: number;
      /** The earliest deadline that fits the minutes (from today), or null if none within a year. */
      earliestDeadline: DayKey | null;
      /** How many of the cards not yet started fit by the deadline (0: reviews alone fill the time). */
      cardsThatFit: number;
    };


/** The smallest value in [low, high] for which `ok` holds, assuming it stays true above; null if none. */
function firstTrue(low: number, high: number, ok: (n: number) => boolean): number | null {
  if (low > high || !ok(high)) return null;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (ok(mid)) high = mid;
    else low = mid + 1;
  }
  return low;
}

/**
 * Checks a goal against `minutesPerDay` (null: no limit, always fits). Alternatives start the
 * plan again today, as saving them would.
 */
export function checkFeasibility(input: WorkloadInput, minutesPerDay: number | null): Feasibility {
  const today = toDayKey(input.now);
  const busiestMinutes = forecastWorkload(input).busiest?.minutes ?? 0;
  if (minutesPerDay === null || busiestMinutes <= minutesPerDay) {
    return { fits: true, busiestMinutes };
  }
  // One context for every candidate: started cards are simulated once, new cards per day once.
  const ctx = createWorkloadContext(
    input,
    Math.max(MAX_GOAL_DAYS, daysBetween(today, input.deadline) + 1),
  );
  const fresh = { ...input, startedOn: today };
  const fits = (candidate: WorkloadInput) =>
    (forecastInContext(ctx, candidate).busiest?.minutes ?? 0) <= minutesPerDay;

  // Later deadlines spread the work, so they mostly fit better; the search assumes that and
  // then confirms the answer (stepping on a few days if the forecast says otherwise).
  const from = Math.max(0, daysBetween(today, input.deadline) + 1);
  let days = firstTrue(from, MAX_GOAL_DAYS - 1, (d) =>
    fits({ ...fresh, deadline: addDays(today, d) }),
  );
  while (days !== null && !fits({ ...fresh, deadline: addDays(today, days) })) {
    days = days + 1 < MAX_GOAL_DAYS ? days + 1 : null;
  }

  // Fewer cards means less work on every day; the search assumes that, then confirms.
  const total = input.notStarted;
  const tooMany = firstTrue(0, total, (n) => !fits({ ...fresh, notStarted: n }));
  let cardsThatFit = tooMany === null ? total : Math.max(0, tooMany - 1);
  while (cardsThatFit > 0 && !fits({ ...fresh, notStarted: cardsThatFit })) cardsThatFit--;

  return {
    fits: false,
    busiestMinutes,
    minutesNeeded: busiestMinutes,
    earliestDeadline: days === null ? null : addDays(today, days),
    cardsThatFit,
  };
}
