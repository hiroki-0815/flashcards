// A study goal's daily plan (Task 7B.1). Pure: no database or React. Days are the phone's
// local calendar days; a goal's deadline is a day ("2026-12-18"), and that whole day counts.

/** A local calendar day as "YYYY-MM-DD". */
export type DayKey = string;

export function toDayKey(date: Date): DayKey {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local midnight at the start of `key`'s day; null if `key` is not a real date. */
export function fromDayKey(key: DayKey): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const date = new Date(year, month, day);
  return date.getFullYear() === year && date.getMonth() === month && date.getDate() === day
    ? date
    : null;
}

// Day arithmetic on the calendar numbers in UTC, where every day is 24 hours: a local day
// with a daylight-saving change (23 or 25 hours) can never shift the count.
const utcDay = (key: DayKey) => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

/** Whole calendar days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: DayKey, to: DayKey): number {
  return (utcDay(to) - utcDay(from)) / 86_400_000;
}

/** The day `days` after `key`. */
export function addDays(key: DayKey, days: number): DayKey {
  return new Date(utcDay(key) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Of `daysLeft` days, how many introduce new cards. The last fifth (rounded down) is kept
 * for reviews only, so cards met near the end still come back before the deadline.
 */
export const introDays = (daysLeft: number) => Math.max(1, daysLeft - Math.floor(daysLeft / 5));

/**
 * Days for new cards still left from `today` (at least 1). The review-only days are fixed
 * when the plan starts (the last fifth of its days), so they don't shrink as days pass. Cards
 * still left after the last day for new cards (when behind) are spread over the days remaining.
 */
export function newCardDaysLeft(startedOn: DayKey, deadline: DayKey, today: DayKey): number {
  const lastNewDay = addDays(startedOn, introDays(daysBetween(startedOn, deadline) + 1) - 1);
  return today <= lastNewDay
    ? daysBetween(today, lastNewDay) + 1
    : Math.max(1, daysBetween(today, deadline) + 1);
}

export type GoalCounts = {
  /** Cards in the goal's place now. */
  total: number;
  /** Never studied yet. */
  notStarted: number;
  /** First studied today (they count toward today's target). */
  startedToday: number;
  /** "Memory established" now (study/memory.ts): current, may go down when a word is forgotten. */
  established: number;
};

export type GoalStatus =
  /** The deadline has passed. */
  | 'ended'
  /**
   * An all-word goal's deadline has passed before it was complete (P4b): it keeps going (its
   * words first, new ones at its own pace) until complete or ended by the learner; the
   * deadline stays as it was chosen.
   */
  | 'past-deadline'
  /** Every card has been studied at least once: now it is reviews. */
  | 'all-started'
  | 'on-track'
  /** Fewer cards started than the plan from the goal's first day expected. */
  | 'behind';

export type GoalPlan = {
  /** Days left including today; 0 once the deadline has passed. Null: no deadline (adaptive). */
  daysLeft: number | null;
  /** New cards to start today (the rest spread evenly over the days for new cards). */
  dailyNew: number;
  /** New cards started today. */
  doneToday: number;
  status: GoalStatus;
};

/**
 * Today's plan for a goal set on `startedOn` with `deadline`. Worked out again every day from
 * what is left, so falling behind spreads the rest over the remaining days.
 */
export function planGoal(
  counts: GoalCounts,
  startedOn: DayKey,
  deadline: DayKey,
  today: DayKey,
): GoalPlan {
  const daysLeft = Math.max(0, daysBetween(today, deadline) + 1);
  const doneToday = counts.startedToday;
  if (daysLeft === 0) return { daysLeft, dailyNew: 0, doneToday, status: 'ended' };

  // Today's target is fixed for the day: count today's first answers as still to do.
  const leftAtStartOfToday = counts.notStarted + counts.startedToday;
  const dailyNew = Math.ceil(leftAtStartOfToday / newCardDaysLeft(startedOn, deadline, today));
  if (counts.notStarted === 0) return { daysLeft, dailyNew, doneToday, status: 'all-started' };

  // The plan as set: an even share per day for new cards, from the goal's first day.
  const plannedIntroDays = introDays(daysBetween(startedOn, deadline) + 1);
  const daysBeforeToday = Math.max(0, daysBetween(startedOn, today));
  const expectedBeforeToday = Math.min(
    counts.total,
    Math.ceil((counts.total * Math.min(daysBeforeToday, plannedIntroDays)) / plannedIntroDays),
  );
  const startedBeforeToday = counts.total - leftAtStartOfToday;
  const status = startedBeforeToday < expectedBeforeToday ? 'behind' : 'on-track';
  return { daysLeft, dailyNew, doneToday, status };
}
