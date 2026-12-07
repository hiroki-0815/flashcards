// interpret-goal: rules shared by v4 (core.ts) and the v5 coach turn (turn.ts).

/** A goal's deadline is at most this many days after today (as in the app). */
export const MAX_GOAL_DAYS = 365;
export const MAX_REMINDER_TIMES = 3;
export const TOPICS = ['fsrs', 'forgotten', 'established', 'workload', 'missedDays', 'finish', 'adjust', 'other'] as const;
export type Topic = (typeof TOPICS)[number];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// ---- Dates (whole days, no time zone: the learner's local date comes from the app) ----------

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const toUtc = (day: string) => new Date(`${day}T00:00:00Z`);
/** A real calendar date in YYYY-MM-DD (not 2026-02-30). */
export const isDay = (day: string) =>
  DAY.test(day) && !Number.isNaN(toUtc(day).getTime()) && toUtc(day).toISOString().slice(0, 10) === day;
export const addDays = (day: string, days: number) =>
  new Date(toUtc(day).getTime() + days * 86_400_000).toISOString().slice(0, 10);
export const weekday = (day: string) => WEEKDAYS[toUtc(day).getUTCDay()];

