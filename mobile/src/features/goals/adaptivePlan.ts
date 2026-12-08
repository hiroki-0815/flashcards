// Adaptive plan (C9 recovery-first, step 1). Pure: no database or React.
//
// A plan that keeps the learner's minutes and every word of the goal, with no fixed date:
// each day, reviews that are due come first, most overdue first (as in today's list), up to the
// day's time; reviews that don't fit wait for the next day, never dropped. New words start only
// with the time left, and only as many as also leave room for their own reviews over the next
// LOOKAHEAD_DAYS days, so they never push the coming days over the time. When reviews pile up
// again, fewer (or no) new words start until there is room. A finish is estimated only when the
// day-by-day simulation starts every word within the horizon; otherwise there is none.
//
// The same rule (`newWordsThatFit`) decides today's new words in the forecast and, later, in
// the real daily list, so the two agree. Every card is stepped through FSRS as if answered
// "Good", with the same allowance for forgetting as the workload forecast.
import { review, type Progress } from '@/features/study/scheduler';

import { addDays, fromDayKey, toDayKey, type DayKey } from './goalPlan';
import type { Pace } from './workload';

/** How far ahead new words' own reviews are checked against the time. */
export const LOOKAHEAD_DAYS = 14;
/** A forgotten review costs about this many more answers ("Again", then relearning). */
const LAPSE_EXTRA_ANSWERS = 2;
/** Safety cap: a card is never answered more often than this in one simulated day. */
const MAX_ANSWERS_PER_DAY = 20;
const REVIEW = 2;

/**
 * The answers one due card is counted as, in the forecast and today's list alike: 1, or a
 * little more for a review (it may be forgotten, then relearned in the same sitting).
 */
export function dueCardAnswers(progress: Pick<Progress, 'state'>, retention: number): number {
  return progress.state === REVIEW ? 1 + (1 - retention) * LAPSE_EXTRA_ANSWERS : 1;
}

export type NewWordsInput = {
  /** Answers a day's time allows. */
  budget: number;
  /** Answers already given today. */
  answeredToday: number;
  /** Answers today's due reviews need (all of them, however many fit). */
  dueToday: number;
  /** Answers already due on each of the next days (index 0 = tomorrow), before new words. */
  upcoming: readonly number[];
  /** Answers a new word takes on its first day. */
  firstDayAnswers: number;
  /** One new word's expected answers on each of the next days (index 0 = tomorrow). */
  laterAnswers: readonly number[];
  /** Goal words not started yet. */
  wordsLeft: number;
};

/**
 * How many new words start today: as many as fit both the time left after every due review,
 * and each of the next days with what is already due then. None while reviews fill today or
 * a coming day. Never more than the steady share the time sustains (the day's answers over
 * what one new word takes in its first LOOKAHEAD_DAYS days), so new words come evenly rather
 * than in bursts that leave the next days without room.
 */
export function newWordsThatFit(input: NewWordsInput): number {
  const { budget, firstDayAnswers } = input;
  let n = Math.max(0, input.wordsLeft);
  const perWord = firstDayAnswers + input.laterAnswers.reduce((sum, a) => sum + a, 0);
  if (perWord > 0) n = Math.min(n, Math.max(1, Math.floor(budget / perWord)));
  if (firstDayAnswers > 0) {
    const roomToday = budget - input.answeredToday - input.dueToday;
    n = Math.min(n, Math.floor(roomToday / firstDayAnswers));
  }
  input.laterAnswers.forEach((perWord, d) => {
    if (perWord <= 0) return;
    n = Math.min(n, Math.floor((budget - (input.upcoming[d] ?? 0)) / perWord));
  });
  return Math.max(0, n);
}

export type AdaptiveInput = {
  now: Date;
  /** Every started card of the language: their reviews share the learner's time. */
  started: readonly Progress[];
  /** Goal words never studied. */
  notStarted: number;
  /** Answers already given today (they used part of today's time). */
  answeredToday: number;
  minutesPerDay: number;
  pace: Pace;
  retention: number;
  /** Days simulated from today (today = 1). */
  horizon: number;
};

export type AdaptiveDay = {
  day: DayKey;
  /** Due reviews answered (cards met on earlier days). */
  reviews: number;
  /** Their answers, with the forgetting allowance. */
  reviewAnswers: number;
  newWords: number;
  /** Minutes, rounded up: never more than the day's time. */
  minutes: number;
  /** Due reviews that did not fit and wait for the next day. */
  waiting: number;
};

export type AdaptiveForecast = {
  days: AdaptiveDay[];
  /** The day the last goal word starts, or null if not within the horizon (no estimate). */
  allStartedOn: DayKey | null;
};

/**
 * Cards alike (same progress), counted together: new words of one day are all alike. A group of
 * new words (`central`) follows the central intervals: its cards each get their own fuzz in
 * the app, spread around that path, so moving them all by one card's fuzz would pile whole
 * days of words onto one day. A started card is its own group with its real (fuzzed) dates.
 */
type Group = { progress: Progress; count: number; order: number; central?: boolean };

/** When the learner is assumed to study on day `i`: now today, midday on later days. */
function studyTimes(now: Date, today: DayKey, horizon: number): Date[] {
  return Array.from({ length: horizon }, (_, i) => {
    if (i === 0) return now;
    const midday = fromDayKey(addDays(today, i))!;
    midday.setHours(12);
    return midday;
  });
}

/** Answers a card "Good" while it is due before `end` (learning steps come back the same day). */
function answerDay(progress: Progress, at: Date, end: number, retention: number, fuzz = true) {
  let current = progress;
  let answers = 0;
  for (let k = 0; k < MAX_ANSWERS_PER_DAY && current.due.getTime() < end; k++) {
    const wasReview = current.state === REVIEW;
    const when = current.due > at ? current.due : at;
    current = review(current, 'good', when, retention, { fuzz }).progress;
    answers += wasReview ? 1 + (1 - retention) * LAPSE_EXTRA_ANSWERS : 1;
  }
  return { progress: current, answers };
}

/**
 * A fresh card's first day at `at`, then its expected answers on each of the next days. The
 * central path (no fuzz) unless `fuzz`: what a day's new words average around.
 */
export function newWordPath(
  at: Date,
  dayEnds: number[],
  first: number,
  retention: number,
  fuzz = false,
) {
  const fresh: Progress = {
    due: at,
    stability: 0,
    difficulty: 0,
    scheduledDays: 0,
    learningSteps: 0,
    reps: 0,
    lapses: 0,
    state: 0,
    lastReview: null,
  };
  const { progress } = answerDay(fresh, at, dayEnds[first], retention, fuzz);
  const later: number[] = [];
  let current = progress;
  for (let d = 1; d <= LOOKAHEAD_DAYS; d++) {
    const day = first + d;
    const start = dayEnds[day - 1];
    const end = dayEnds[day] ?? start + 86_400_000 * 2;
    if (current.due.getTime() >= end) {
      later.push(0);
      continue;
    }
    const midday = new Date(Math.max(start, current.due.getTime()));
    // Costed as a due card is (see dueCardAnswers); answered to find its next due day.
    later.push(dueCardAnswers(current, retention));
    const done = answerDay(current, midday, end, retention, fuzz);
    current = done.progress;
  }
  return { afterFirstDay: progress, later };
}

/**
 * Day by day from today: reviews first within the time, then the new words that fit (see the
 * module note). Never more than the time on any day; nothing is dropped.
 */
export function forecastAdaptive(input: AdaptiveInput): AdaptiveForecast {
  const { now, retention, pace } = input;
  const today = toDayKey(now);
  const horizon = Math.max(0, input.horizon);
  const budget = (input.minutesPerDay * 60) / pace.secondsPerAnswer;
  const times = studyTimes(now, today, horizon);
  // dayEnds[i]: the start of day i + 1 (local midnight), for i up to the lookahead past the horizon.
  const dayEnds = Array.from({ length: horizon + LOOKAHEAD_DAYS + 1 }, (_, i) =>
    fromDayKey(addDays(today, i + 1))!.getTime(),
  );
  // One new word's own reviews over the next days are the same whichever day it starts on
  // (worked out from tomorrow's midday, a typical day; central intervals, see Group).
  const tomorrowMidday = fromDayKey(addDays(today, 1))!;
  tomorrowMidday.setHours(12);
  const path = horizon > 0 ? newWordPath(tomorrowMidday, dayEnds, 1, retention) : null;

  let order = 0;
  let groups: Group[] = input.started.map((progress) => ({ progress, count: 1, order: order++ }));
  let wordsLeft = Math.max(0, input.notStarted);
  let allStartedOn: DayKey | null = wordsLeft === 0 ? today : null;
  const days: AdaptiveDay[] = [];

  for (let i = 0; i < horizon; i++) {
    const end = dayEnds[i];
    const dayBudget = Math.max(0, i === 0 ? budget - input.answeredToday : budget);
    // Each due card is answered (to find its next due day) and costed as today's list costs
    // it (dueCardAnswers), so the forecast and the list split the time the same way.
    const due = dueInOrder(groups, end).map((g) => ({
      group: g,
      done: answerDay(g.progress, times[i], end, retention, !g.central),
    }));
    const dueToday = due.reduce(
      (sum, d) => sum + d.group.count * dueCardAnswers(d.group.progress, retention),
      0,
    );

    // Decided before studying, from what is due (as the real list is).
    let newWords = 0;
    if (wordsLeft > 0 && path) {
      const upcoming = new Array<number>(LOOKAHEAD_DAYS).fill(0);
      for (const g of groups) {
        if (g.progress.state === 0 || g.progress.due.getTime() < end) continue;
        const k = dayIndex(dayEnds, g.progress.due.getTime()) - i - 1; // 0 = tomorrow
        if (k < LOOKAHEAD_DAYS) upcoming[k] += g.count * dueCardAnswers(g.progress, retention);
      }
      newWords = newWordsThatFit({
        budget,
        answeredToday: i === 0 ? input.answeredToday : 0,
        dueToday,
        upcoming,
        firstDayAnswers: pace.answersPerNewCard,
        laterAnswers: path.later,
        wordsLeft,
      });
    }

    // Reviews in priority order while they fit; the rest wait (a group may split).
    let left = dayBudget - newWords * pace.answersPerNewCard;
    let reviews = 0;
    let reviewAnswers = 0;
    let waiting = 0;
    const next: Group[] = [];
    const fits = fitInOrder(
      due.map((d) => ({ count: d.group.count, each: dueCardAnswers(d.group.progress, retention) })),
      left,
    );
    due.forEach(({ group: g, done }, k) => {
      const fit = fits[k];
      if (fit > 0) {
        next.push({ progress: done.progress, count: fit, order: g.order, central: g.central });
        reviews += fit;
        reviewAnswers += fit * dueCardAnswers(g.progress, retention);
      }
      if (fit < g.count) {
        next.push({ ...g, count: g.count - fit });
        waiting += g.count - fit;
      }
    });
    for (const g of groups) {
      if (!(g.progress.state !== 0 && g.progress.due.getTime() < end)) next.push(g);
    }
    if (newWords > 0 && path) {
      const first = i === 0 ? newWordPath(times[0], dayEnds, 0, retention).afterFirstDay : null;
      const progress = first ?? shiftDays(path.afterFirstDay, i - 1);
      next.push({ progress, count: newWords, order: order++, central: true });
      wordsLeft -= newWords;
      if (wordsLeft === 0) allStartedOn = addDays(today, i);
    }
    groups = next;

    const answers = reviewAnswers + newWords * pace.answersPerNewCard;
    days.push({
      day: addDays(today, i),
      reviews,
      reviewAnswers,
      newWords,
      minutes: Math.ceil((answers * pace.secondsPerAnswer) / 60 - 1e-9),
      waiting,
    });
  }
  return { days, allStartedOn };
}

/**
 * Today's due reviews in the order today's list takes them: most overdue first (then the order
 * the cards came in). Not yet studied cards are not reviews.
 */
export function dueInOrder<G extends { progress: Pick<Progress, 'due' | 'state'>; order: number }>(
  groups: readonly G[],
  endOfDay: number,
): G[] {
  return groups
    .filter((g) => g.progress.state !== 0 && g.progress.due.getTime() < endOfDay)
    .sort((a, b) => a.progress.due.getTime() - b.progress.due.getTime() || a.order - b.order);
}

/**
 * How many of each (in priority order) fit `answers`: strictly in order, so once one does
 * not fit whole, nothing after it goes ahead (a less overdue review never jumps the queue).
 */
export function fitInOrder(
  items: readonly { count: number; each: number }[],
  answers: number,
): number[] {
  let left = answers;
  return items.map(({ count, each }) => {
    const fit = left <= 0 ? 0 : Math.min(count, Math.floor((left + 1e-9) / each));
    left = fit < count ? 0 : left - fit * each;
    return fit;
  });
}

/** The day index (0 = today) a time falls on: the first day whose end is after it. */
export function dayIndex(dayEnds: readonly number[], time: number): number {
  let low = 0;
  let high = dayEnds.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (time < dayEnds[mid]) high = mid;
    else low = mid + 1;
  }
  return low;
}

/** A card's progress moved by whole days (a new word started on another day behaves alike). */
export function shiftDays(progress: Progress, days: number): Progress {
  const shift = (d: Date) => {
    const moved = new Date(d);
    moved.setDate(moved.getDate() + days);
    return moved;
  };
  return {
    ...progress,
    due: shift(progress.due),
    lastReview: progress.lastReview ? shift(progress.lastReview) : null,
  };
}
