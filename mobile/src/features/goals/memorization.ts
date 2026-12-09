// Memorization forecast (M1): when a goal's words will be memorized, not just studied once.
// Pure: no database, React or AI.
//
// "Memorized" is the app's own "memory established" (study/memory.ts), checked with the same
// function. The forecast is a Monte Carlo simulation of the learner's days: in each run, every
// review is a real recall attempt that succeeds with the chance FSRS predicts for that card at
// that moment (so a review that waits is riskier); a miss is answered "Again" and relearned, a
// success "Good", both through the app's scheduler. The daily time is shared with the rest of the
// library's reviews, most overdue first; what doesn't fit waits for the next day. New words
// follow a rule (at my own pace: today's list rule; by a day: spread until then). Many runs
// give a range, never one exact date; a target no run reaches within the horizon has no date.
//
// Cost is bounded whatever the size of the goal: at most `maxWords` words are simulated, a
// stratified sample where each stands for several (in time and in coverage). The rest of the
// library is costed once by the caller (`otherReviewLoad`), not per run.
import { isMemoryEstablished, MEMORY_ESTABLISHED } from '@/features/study/memory';
import {
  daysUntilRecallBelow,
  recallAt,
  review,
  reviewRecalled,
  type Progress,
} from '@/features/study/scheduler';

import {
  dayIndex,
  dueCardAnswers,
  fitInOrder,
  newWordPath,
  newWordsThatFit,
  LOOKAHEAD_DAYS,
} from './adaptivePlan';
import { addDays, daysBetween, fromDayKey, toDayKey, type DayKey } from './goalPlan';
import { createWorkloadContext, type Pace } from './workload';

/** Shares of the goal's words memorized that a plan can aim for. 90% is the default. */
export const TARGETS = [0.9, 0.95, 1] as const;
export type Target = (typeof TARGETS)[number];
/** The target a goal aims at unless the learner chooses another. */
export const DEFAULT_TARGET: Target = 0.9;

/** Defaults sized for a phone (see docs/development-plan.md, M1 and M5). */
export const DEFAULT_RUNS = 32;
export const DEFAULT_MAX_WORDS = 160;
/** A date is given when at least this share of runs reaches the target (the "likely" day)… */
const LIKELY_SHARE = 0.5;
/** …and "possibly as late as" when at least this share does. */
const LATE_SHARE = 0.8;
/** Safety cap: a card is never answered more often than this in one simulated day. */
const MAX_ANSWERS_PER_DAY = 20;
const REVIEW = 2;

/** How new words start: at the learner's own pace, or spread until a day. */
export type NewWordRule = { kind: 'ownPace' } | { kind: 'by'; lastNewDay: DayKey };

export type MemorizationInput = {
  now: Date;
  /** The goal's words already studied (their own stability, difficulty, lapses). */
  goalStarted: readonly Progress[];
  /** The goal's words never studied. */
  goalNotStarted: number;
  /** Answers the rest of the library's reviews need on each day (index 0 = today). */
  otherAnswers: readonly number[];
  /** Answers the rest of the library already owes today (overdue before today). */
  otherOverdue: number;
  /** Answers already given today (they used part of today's time). */
  answeredToday: number;
  /** The learner's daily time; null: no limit. */
  minutesPerDay: number | null;
  pace: Pace;
  /** FSRS's desired recall (the memory target reviews are scheduled for), not coverage. */
  retention: number;
  newWords: NewWordRule;
  /** Days simulated from today (today = 1). */
  horizon: number;
  runs?: number;
  seed?: number;
  maxWords?: number;
  /**
   * The learner's calibration: FSRS's predicted odds of recall are multiplied by this (1 = as
   * FSRS predicts; below 1: they recall less than predicted). See `recallCalibration`.
   */
  recallOdds?: number;
};

/** One run: what happened on each day. */
export type MemorizationRun = {
  /** Share of the goal's words memorized at the end of each day. */
  coverage: Float32Array;
  /** The first day index each target was reached (TARGETS order), or null. */
  reached: (number | null)[];
  /** The day index every word had been studied once, or null. */
  allStarted: number | null;
  /** Minutes studied on each day (all reviews and new words). */
  minutes: Float32Array;
  /** New words started on each day (the goal's real count, not the sample's). */
  newWords: Float32Array;
};

export type MemorizationForecast = {
  today: DayKey;
  horizon: number;
  totalWords: number;
  /** Whether only a sample of the words was simulated (more than `maxWords`). */
  sampled: boolean;
  runs: MemorizationRun[];
};

/** A likely day and how late it might be; null parts: not within the horizon. */
export type DayRange = { likely: DayKey; late: DayKey | null };

// ---- Random numbers -------------------------------------------------------------------------

/** A small seeded generator (mulberry32): the same seed always gives the same runs. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Recall with the learner's calibration (on the odds, so it stays between 0 and 1). */
function calibrated(p: number, odds: number): number {
  if (odds === 1 || p <= 0 || p >= 1) return p;
  return (p * odds) / (p * odds + (1 - p));
}

// ---- The rest of the library ----------------------------------------------------------------

/**
 * Answers the rest of the library's reviews need each day, and today's overdue answers: worked
 * out once, as the workload forecast does (each due card answered "Good", with an allowance for
 * forgetting), and shared by every run.
 */
export function otherReviewLoad(
  others: readonly Progress[],
  now: Date,
  horizon: number,
  retention: number,
  pace: Pace,
): { otherAnswers: number[]; otherOverdue: number } {
  const today = toDayKey(now);
  const ctx = createWorkloadContext(
    {
      now,
      startedOn: today,
      deadline: addDays(today, horizon - 1),
      notStarted: 0,
      startedToday: 0,
      started: others,
      retention,
      pace,
    },
    horizon,
  );
  return { otherAnswers: ctx.startedLoad.answers, otherOverdue: ctx.startedLoad.overdueAnswers };
}

// ---- One run --------------------------------------------------------------------------------

type Word = {
  progress: Progress;
  /** How many of the goal's words this one stands for. */
  weight: number;
  /** The day index its current progress started (its last answer's day). */
  since: number;
};

/**
 * A sample of the started words, at most `max`, each standing for the same number of words:
 * taken evenly through them ordered by stage and stability, so weak and strong memories are
 * represented in proportion.
 */
function sampleStarted(started: readonly Progress[], max: number): Progress[] {
  if (started.length <= max) return [...started];
  const ordered = [...started].sort((a, b) => a.state - b.state || a.stability - b.stability);
  return Array.from(
    { length: max },
    (_, k) => ordered[Math.floor(((k + 0.5) * ordered.length) / max)],
  );
}

type Shared = {
  input: MemorizationInput;
  today: DayKey;
  horizon: number;
  dayEnds: number[];
  dayEndDates: Date[];
  studyTimes: Date[];
  budget: number;
  started: Progress[];
  startedWeight: number;
  newSimulated: number;
  newWeight: number;
  totalWords: number;
  /**
   * A new word's expected answers on the days after it starts, by start day (worked out once,
   * shared by every run: FSRS's fuzz makes it depend on the day).
   */
  laterAnswersByDay: Map<number, number[]>;
  /** A new word's progress after its first day, by start day and its place in that day's list. */
  firstDays: Map<string, Progress>;
  recallOdds: number;
  lastNewIndex: number | null;
};

function prepare(input: MemorizationInput): Shared {
  const today = toDayKey(input.now);
  const horizon = Math.max(0, input.horizon);
  const maxWords = Math.max(1, input.maxWords ?? DEFAULT_MAX_WORDS);
  const total = input.goalStarted.length + Math.max(0, input.goalNotStarted);
  // Sampled words: the started and the new in proportion.
  const startedShare = total === 0 ? 0 : input.goalStarted.length / total;
  const startedSlots =
    total <= maxWords
      ? input.goalStarted.length
      : Math.max(input.goalStarted.length > 0 ? 1 : 0, Math.round(maxWords * startedShare));
  const newSlots =
    total <= maxWords
      ? input.goalNotStarted
      : Math.max(input.goalNotStarted > 0 ? 1 : 0, maxWords - startedSlots);
  const started = sampleStarted(input.goalStarted, startedSlots);
  const dayEnds = Array.from({ length: horizon + LOOKAHEAD_DAYS + 1 }, (_, i) =>
    fromDayKey(addDays(today, i + 1))!.getTime(),
  );
  const studyTimes = Array.from({ length: horizon }, (_, i) => {
    if (i === 0) return input.now;
    const midday = fromDayKey(addDays(today, i))!;
    midday.setHours(12);
    return midday;
  });
  const lastNewIndex =
    input.newWords.kind === 'by'
      ? Math.max(0, daysBetween(today, input.newWords.lastNewDay))
      : null;
  return {
    input,
    today,
    horizon,
    dayEnds,
    dayEndDates: dayEnds.map((t) => new Date(t)),
    studyTimes,
    budget:
      input.minutesPerDay === null
        ? Infinity
        : (input.minutesPerDay * 60) / input.pace.secondsPerAnswer,
    started,
    startedWeight: started.length === 0 ? 0 : input.goalStarted.length / started.length,
    newSimulated: newSlots,
    newWeight: newSlots === 0 ? 0 : input.goalNotStarted / newSlots,
    totalWords: total,
    laterAnswersByDay: new Map(),
    firstDays: new Map(),
    recallOdds: input.recallOdds ?? 1,
    lastNewIndex,
  };
}

/**
 * Adds a word's memorized days, from `since` up to (not including) `until`, to `diff` (a
 * difference array of weights by day). Its progress doesn't change in between and recall only
 * falls, so once memorized at the end of `since` (the app's check) it stays so until recall
 * falls below the line: the day that happens comes from the forgetting curve.
 */
function addMemorized(shared: Shared, word: Word, until: number, diff: Float64Array) {
  const { progress, since } = word;
  const last = Math.min(until, shared.horizon) - 1;
  if (last < since || !isMemoryEstablished(progress, shared.dayEndDates[since])) return;
  // Memorized while whole days since the last answer < `days`: day ends before this moment.
  const days = daysUntilRecallBelow(progress.stability, MEMORY_ESTABLISHED.MIN_RECALL);
  const fallsAt = progress.lastReview!.getTime() + days * 86_400_000;
  const lastHeld = Math.min(last, dayIndex(shared.dayEnds, fallsAt - 1) - 1);
  diff[since] += word.weight;
  diff[lastHeld + 1] -= word.weight;
}

/**
 * When the `k`-th answer of day `i` is given: the day's study time plus `k` answers at the
 * learner's pace (a session answers cards one after another; FSRS's fuzz is seeded from the
 * answer's time, so cards answered together still get their own intervals, as in the app).
 */
function answerTime(shared: Shared, i: number, k: number): number {
  return shared.studyTimes[i].getTime() + k * shared.input.pace.secondsPerAnswer * 1000;
}

function laterAnswersOn(shared: Shared, i: number): number[] {
  let later = shared.laterAnswersByDay.get(i);
  if (!later) {
    // The central path: what one more word adds on average (its own fuzz is not known yet).
    later = newWordPath(shared.studyTimes[i], shared.dayEnds, i, shared.input.retention).later;
    shared.laterAnswersByDay.set(i, later);
  }
  return later;
}

/** The `j`-th new word of day `i` after its first day (the same in every run). */
function firstDayOf(shared: Shared, i: number, j: number): Progress {
  const key = `${i}:${j}`;
  let progress = shared.firstDays.get(key);
  if (!progress) {
    const at = new Date(answerTime(shared, i, j * shared.input.pace.answersPerNewCard));
    progress = newWordPath(at, shared.dayEnds, i, shared.input.retention, true).afterFirstDay;
    shared.firstDays.set(key, progress);
  }
  return progress;
}

/** Answers "Good" while the card is due before `end` (learning and relearning steps). */
function finishDay(progress: Progress, at: Date, end: number, retention: number) {
  let current = progress;
  let answers = 0;
  for (let k = 0; k < MAX_ANSWERS_PER_DAY && current.due.getTime() < end; k++) {
    const when = current.due > at ? current.due : at;
    current = review(current, 'good', when, retention).progress;
    answers++;
  }
  return { progress: current, answers };
}

function simulateRun(shared: Shared, random: () => number): MemorizationRun {
  const { input, horizon, dayEnds, budget } = shared;
  const { retention, pace } = input;
  const words: Word[] = shared.started.map((progress) => ({
    progress,
    weight: shared.startedWeight,
    since: 0,
  }));
  const diff = new Float64Array(horizon + 1);
  const minutes = new Float32Array(horizon);
  const newWords = new Float32Array(horizon);
  let realLeft = Math.max(0, input.goalNotStarted);
  let simulatedLeft = shared.newSimulated;
  let carry = 0;
  let otherBacklog = input.otherOverdue;
  let allStarted: number | null = realLeft === 0 ? 0 : null;

  for (let i = 0; i < horizon; i++) {
    const end = dayEnds[i];
    const dayBudget = Math.max(0, i === 0 ? budget - input.answeredToday : budget);
    const { due, each, goalDemand } = dueOn(shared, words, i);
    const otherDemand = otherBacklog + (input.otherAnswers[i] ?? 0);

    // Today's new words, decided before studying (reviews come first).
    const newReal = newWordsOn(shared, words, i, realLeft, goalDemand + otherDemand);

    // Reviews share the time left, most overdue first; the rest wait.
    const room = Math.max(0, dayBudget - newReal * pace.answersPerNewCard);
    const demand = goalDemand + otherDemand;
    const share = demand <= room ? 1 : room / demand;
    const otherDone = otherDemand * share;
    otherBacklog = otherDemand - otherDone;
    const fits = fitInOrder(
      each.map((a) => ({ count: 1, each: a })),
      goalDemand * share,
    );
    let goalAnswers = 0;
    due.forEach((word, k) => {
      if (fits[k] === 0) return;
      const at = new Date(Math.max(word.progress.due.getTime(), answerTime(shared, i, k)));
      let next: Progress;
      let answers = 1;
      if (word.progress.state === REVIEW) {
        const recall = calibrated(recallAt(word.progress, at), shared.recallOdds);
        if (random() < recall) {
          next = reviewRecalled(word.progress, at, retention);
        } else {
          const relearn = finishDay(
            review(word.progress, 'again', at, retention).progress,
            at,
            end,
            retention,
          );
          next = relearn.progress;
          answers += relearn.answers;
        }
      } else {
        const done = finishDay(word.progress, at, end, retention);
        next = done.progress;
        answers = Math.max(1, done.answers);
      }
      addMemorized(shared, word, i, diff);
      word.progress = next;
      word.since = i;
      goalAnswers += word.weight * answers;
    });

    // New words: the real count, as sampled words (each stands for newWeight words).
    if (newReal > 0) {
      realLeft -= newReal;
      carry += newReal / shared.newWeight;
      let count =
        realLeft === 0 ? simulatedLeft : Math.min(simulatedLeft, Math.floor(carry + 1e-9));
      carry -= count;
      simulatedLeft -= count;
      for (let j = 0; j < count; j++) {
        words.push({ progress: firstDayOf(shared, i, j), weight: shared.newWeight, since: i });
      }
      if (realLeft === 0) allStarted = i;
    }

    newWords[i] = newReal;
    minutes[i] =
      ((otherDone + goalAnswers + newReal * pace.answersPerNewCard) * pace.secondsPerAnswer) / 60;
  }
  for (const word of words) addMemorized(shared, word, horizon, diff);

  // Coverage by day, then the first day each target is reached.
  const coverage = new Float32Array(horizon);
  let running = 0;
  for (let i = 0; i < horizon; i++) {
    running += diff[i];
    coverage[i] = shared.totalWords === 0 ? 0 : running / shared.totalWords;
  }
  const reached = TARGETS.map((target) => {
    const day = coverage.findIndex((c) => c >= target - 1e-6);
    return day === -1 ? null : day;
  });
  return { coverage, reached, allStarted, minutes, newWords };
}

/** The goal's words due on day `i`, most overdue first, and the answers each will need. */
function dueOn(shared: Shared, words: readonly Word[], i: number) {
  const { retention } = shared.input;
  const end = shared.dayEnds[i];
  const due = words
    .filter((w) => w.progress.due.getTime() < end)
    .sort((a, b) => a.progress.due.getTime() - b.progress.due.getTime());
  const each = due.map((w) => w.weight * dueCardAnswers(w.progress, retention));
  return { due, each, goalDemand: each.reduce((sum, a) => sum + a, 0) };
}

/**
 * A day's new words: the one rule a plan's new words follow, for every simulated day and for
 * Today (`todayNewWords`), so what was simulated is what is studied (P3). Decided before
 * studying, reviews first: own pace starts what fits now and later (`newWordsThatFit`); a spread
 * starts an even share of the words left on each day to its last day, as far as the time left
 * after the day's reviews allows (all that fit once that day has passed).
 */
function newWordsOn(
  shared: Shared,
  words: readonly Word[],
  i: number,
  wordsLeft: number,
  dueToday: number,
): number {
  if (wordsLeft <= 0) return 0;
  const { input, budget, dayEnds } = shared;
  const { retention, pace } = input;
  const answeredToday = i === 0 ? input.answeredToday : 0;
  if (input.newWords.kind === 'ownPace') {
    const end = dayEnds[i];
    const upcoming = new Array<number>(LOOKAHEAD_DAYS).fill(0);
    for (const w of words) {
      const t = w.progress.due.getTime();
      if (t < end) continue;
      const k = dayIndex(dayEnds, t) - i - 1;
      if (k < LOOKAHEAD_DAYS) upcoming[k] += w.weight * dueCardAnswers(w.progress, retention);
    }
    for (let k = 0; k < LOOKAHEAD_DAYS; k++) upcoming[k] += input.otherAnswers[i + 1 + k] ?? 0;
    return newWordsThatFit({
      budget,
      answeredToday,
      dueToday,
      upcoming,
      firstDayAnswers: pace.answersPerNewCard,
      laterAnswers: laterAnswersOn(shared, i),
      wordsLeft,
    });
  }
  const daysLeft = Math.max(1, (shared.lastNewIndex ?? 0) - i + 1);
  const spread = Math.ceil(wordsLeft / daysLeft);
  const room = Math.max(0, budget - answeredToday - dueToday);
  return Math.min(wordsLeft, spread, Math.floor(room / pace.answersPerNewCard));
}

/**
 * Today's new words for a plan (how many more to start today): the first day of its forecast,
 * decided by the same rule as every simulated day. Today's list uses it, so a saved plan runs
 * what the forecast simulated. No randomness: a day's new words are decided before its answers.
 */
export function todayNewWords(input: MemorizationInput): number {
  const shared = prepare({ ...input, horizon: Math.max(1, input.horizon) });
  const words: Word[] = shared.started.map((progress) => ({
    progress,
    weight: shared.startedWeight,
    since: 0,
  }));
  const { goalDemand } = dueOn(shared, words, 0);
  const otherDemand = input.otherOverdue + (input.otherAnswers[0] ?? 0);
  return newWordsOn(shared, words, 0, Math.max(0, input.goalNotStarted), goalDemand + otherDemand);
}

// ---- Runs -----------------------------------------------------------------------------------

/**
 * The runs one at a time, so a caller can yield to the UI between them (see
 * `forecastMemorizationAsync`). Returns the forecast when done.
 */
export function* memorizationRuns(
  input: MemorizationInput,
): Generator<number, MemorizationForecast, void> {
  const shared = prepare(input);
  const runs: MemorizationRun[] = [];
  const count = Math.max(1, input.runs ?? DEFAULT_RUNS);
  const seed = input.seed ?? 1;
  for (let r = 0; r < count; r++) {
    runs.push(simulateRun(shared, generator(seed * 7919 + r)));
    if (r < count - 1) yield r + 1;
  }
  return {
    today: shared.today,
    horizon: shared.horizon,
    totalWords: shared.totalWords,
    sampled: shared.started.length + shared.newSimulated < shared.totalWords,
    runs,
  };
}

/** All runs at once (tests, or small goals). */
export function forecastMemorization(input: MemorizationInput): MemorizationForecast {
  const runs = memorizationRuns(input);
  for (;;) {
    const step = runs.next();
    if (step.done) return step.value;
  }
}

/** Thrown when a forecast is no longer wanted (its inputs changed, the screen closed). */
export class ForecastCancelled extends Error {
  constructor() {
    super('forecast cancelled');
    this.name = 'ForecastCancelled';
  }
}

/**
 * All runs without blocking the UI: a few runs, then a pause for the next frame, until done.
 * `budgetMs`: the most time spent before pausing. `signal`: stops at the next pause, throwing
 * `ForecastCancelled`.
 */
export async function forecastMemorizationAsync(
  input: MemorizationInput,
  budgetMs = 12,
  pause: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 0)),
  signal?: AbortSignal,
): Promise<MemorizationForecast> {
  if (signal?.aborted) throw new ForecastCancelled();
  const runs = memorizationRuns(input);
  let started = Date.now();
  for (;;) {
    const step = runs.next();
    if (step.done) return step.value;
    if (Date.now() - started >= budgetMs) {
      await pause();
      if (signal?.aborted) throw new ForecastCancelled();
      started = Date.now();
    }
  }
}

// ---- Reading a forecast ---------------------------------------------------------------------

/** The value at a share of the sorted runs (nulls last: not reached). */
function quantile(values: (number | null)[], share: number): number | null {
  const sorted = values.map((v) => v ?? Infinity).sort((a, b) => a - b);
  const v = sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)];
  return Number.isFinite(v) ? v : null;
}

const dayOf = (forecast: MemorizationForecast, index: number) => addDays(forecast.today, index);

/** Range for day indexes across runs: likely (half of runs by then), late (most runs by then). */
function rangeOf(forecast: MemorizationForecast, days: (number | null)[]): DayRange | null {
  const likely = quantile(days, LIKELY_SHARE);
  if (likely === null) return null;
  const late = quantile(days, LATE_SHARE);
  return { likely: dayOf(forecast, likely), late: late === null ? null : dayOf(forecast, late) };
}

/**
 * When the target is first reached: likely day and how late it might be; null: not in the
 * horizon. Every word (100%) hinges on the hardest one, which a sample can't stand for: no date
 * for 100% when only a sample was simulated (it would be too early).
 */
export function reachedRange(forecast: MemorizationForecast, target: Target): DayRange | null {
  if (target === 1 && forecast.sampled) return null;
  const k = TARGETS.indexOf(target);
  return rangeOf(
    forecast,
    forecast.runs.map((r) => r.reached[k]),
  );
}

/** When every word has been studied once. */
export function firstLearningRange(forecast: MemorizationForecast): DayRange | null {
  return rangeOf(
    forecast,
    forecast.runs.map((r) => r.allStarted),
  );
}

const indexOf = (forecast: MemorizationForecast, day: DayKey) =>
  Math.min(daysBetween(forecast.today, day), forecast.horizon - 1);

/** The share of runs that reached the target at some point by the end of `day`. */
export function chanceReachedBy(
  forecast: MemorizationForecast,
  target: Target,
  day: DayKey,
): number {
  const k = TARGETS.indexOf(target);
  const i = indexOf(forecast, day);
  if (i < 0) return 0;
  return (
    forecast.runs.filter((r) => r.reached[k] !== null && r.reached[k]! <= i).length /
    forecast.runs.length
  );
}

/** The share of runs still at the target at the end of `day` (forgotten words count against it). */
export function chanceHeldOn(forecast: MemorizationForecast, target: Target, day: DayKey): number {
  const i = indexOf(forecast, day);
  if (i < 0) return 0;
  return forecast.runs.filter((r) => r.coverage[i] >= target - 1e-6).length / forecast.runs.length;
}

/** The median share of words memorized at the end of `day` (what is realistic by then). */
export function coverageOn(forecast: MemorizationForecast, day: DayKey): number {
  const i = indexOf(forecast, day);
  if (i < 0 || forecast.runs.length === 0) return 0;
  return quantile(
    forecast.runs.map((r) => r.coverage[i]),
    0.5,
  )!;
}

/** The median minutes of each day (for the schedule chart). */
export function dailyMinutes(forecast: MemorizationForecast): number[] {
  return Array.from({ length: forecast.horizon }, (_, i) =>
    quantile(
      forecast.runs.map((r) => r.minutes[i]),
      0.5,
    )!,
  );
}

/**
 * Maintenance: the average daily minutes over the four weeks after the target is likely
 * reached (reviews keep memories; null if not reached, or no four weeks left in the horizon).
 */
export function maintenanceMinutes(forecast: MemorizationForecast, target: Target): number | null {
  const range = reachedRange(forecast, target);
  if (!range) return null;
  const from = daysBetween(forecast.today, range.likely) + 1;
  const to = from + 28;
  if (to > forecast.horizon) return null;
  const minutes = dailyMinutes(forecast).slice(from, to);
  return minutes.reduce((sum, m) => sum + m, 0) / minutes.length;
}

// ---- Calibration ----------------------------------------------------------------------------

/** One past answer, as review_logs keeps it. */
export type PastReview = {
  cardId: string;
  /** 1 Again … 4 Easy. */
  rating: number;
  stateBefore: number;
  /** Memory stability after this answer. */
  stability: number;
  reviewedAt: Date;
};

/** Reviews needed before the learner's own record moves the forecast at all. */
export const MIN_CALIBRATION_REVIEWS = 30;
/**
 * How strongly FSRS's defaults are trusted, in reviews (the learner's record outweighs it as
 * it grows).
 */
const PRIOR_REVIEWS = 100;
/**
 * Days of reviews before the forecast counts as the learner's own: a short record can't tell a
 * few bad days from a weak memory. Only the confidence depends on it, not the factor (pulling
 * the factor toward FSRS by days made a genuinely forgetful learner's two-week forecast 10
 * points too optimistic).
 */
const PRIOR_DAYS = 14;
/**
 * A day with more than this many times the reviews of a typical day around it (the median of
 * the days with reviews within a week either side) is unusual: it counts as that many typical
 * days. Around it, not over the whole record: reviews naturally grow as more words are learned.
 */
const UNUSUAL_DAY = 2;
const NEARBY_DAYS = 7;
const MAX_ODDS = 4;

export type Calibration = {
  /** The factor on the odds of recall the forecast uses (1: as FSRS predicts). */
  odds: number;
  /**
   * Provisional while the learner's record is still too small (fewer than PRIOR_REVIEWS
   * reviews' worth of evidence, or fewer than PRIOR_DAYS days): the forecast leans on FSRS's
   * defaults and becomes personal as the learner studies.
   */
  confidence: 'provisional' | 'personal';
  /** Long-term reviews it learned from (a card counted once a day). */
  reviews: number;
  /**
   * The same, as weighed: unusual days count as twice a typical day around them, so `reviews -
   * evidence` is what was set aside (a little for a day when many words came due together;
   * most of a sitting with far more answers than usual).
   */
  evidence: number;
  /** Days with long-term reviews. */
  days: number;
};

/**
 * How the learner recalls compared with FSRS's predictions, as a factor on the odds of recall
 * (1: as predicted). From each long-term review's predicted recall (the previous answer's
 * stability and the days since) and what happened (anything but "Again" is recalled).
 *
 * Every answer stays evidence (an "Again" may be a real difficulty), but a card counts at most
 * once a day (a second answer that day has no whole day since the last), and no day counts more
 * than twice a typical day around it, so one unusual sitting (many cards marked Again at once, reviews long before they
 * were due) moves it no more than a busy day. The best-fitting factor is then
 * pulled toward 1 by how little evidence there is. A short record (few days) gives the same
 * factor but is marked provisional.
 */
export function calibrate(history: readonly PastReview[]): Calibration {
  const samples = recallSamples(history);
  const perDay = new Map<string, number>();
  for (const s of samples) perDay.set(s.day, (perDay.get(s.day) ?? 0) + 1);
  const days = perDay.size;
  if (samples.length < MIN_CALIBRATION_REVIEWS) {
    const reviews = samples.length;
    return { odds: 1, confidence: 'provisional', reviews, evidence: reviews, days };
  }
  const limitOn = new Map<string, number>();
  for (const day of perDay.keys()) {
    const nearby = [...perDay]
      .filter(([other]) => Math.abs(daysBetween(day, other)) <= NEARBY_DAYS)
      .map(([, n]) => n)
      .sort((a, b) => a - b);
    limitOn.set(day, UNUSUAL_DAY * nearby[Math.floor(nearby.length / 2)]);
  }
  const weightOn = (day: string) => Math.min(1, limitOn.get(day)! / perDay.get(day)!);
  const weights = samples.map((s) => weightOn(s.day));
  const evidence = weights.reduce((sum, w) => sum + w, 0);
  // The factor that best explains the answers (weighted log-likelihood, searched on log odds).
  const logLikelihood = (logOdds: number) => {
    const odds = Math.exp(logOdds);
    return samples.reduce((sum, { p, recalled }, k) => {
      const q = calibrated(p, odds);
      return sum + weights[k] * Math.log(recalled ? q : 1 - q);
    }, 0);
  };
  let low = -Math.log(MAX_ODDS);
  let high = Math.log(MAX_ODDS);
  for (let k = 0; k < 60; k++) {
    const a = low + (high - low) / 3;
    const b = high - (high - low) / 3;
    if (logLikelihood(a) < logLikelihood(b)) low = a;
    else high = b;
  }
  const best = (low + high) / 2;
  const trust = evidence / (evidence + PRIOR_REVIEWS);
  return {
    odds: Math.exp(best * trust),
    confidence: evidence >= PRIOR_REVIEWS && days >= PRIOR_DAYS ? 'personal' : 'provisional',
    reviews: samples.length,
    evidence,
    days,
  };
}

/** The calibration factor alone (see `calibrate`). */
export const recallCalibration = (history: readonly PastReview[]) => calibrate(history).odds;

/** Each long-term review's predicted recall (before the answer) and what happened. */
function recallSamples(history: readonly PastReview[]) {
  const byCard = new Map<string, PastReview[]>();
  for (const r of history) {
    const list = byCard.get(r.cardId) ?? [];
    list.push(r);
    byCard.set(r.cardId, list);
  }
  const samples: { cardId: string; day: DayKey; p: number; recalled: boolean }[] = [];
  for (const list of byCard.values()) {
    list.sort((a, b) => a.reviewedAt.getTime() - b.reviewedAt.getTime());
    for (let k = 1; k < list.length; k++) {
      if (list[k].stateBefore !== REVIEW) continue;
      const before = {
        state: REVIEW,
        stability: list[k - 1].stability,
        lastReview: list[k - 1].reviewedAt,
      };
      const p = recallAt(before, list[k].reviewedAt);
      if (p <= 0 || p >= 1) continue;
      // (A second answer the same day has no whole day since the last: recall 1, left out above,
      // so a card counts at most once a day.)
      samples.push({
        cardId: list[k].cardId,
        day: toDayKey(list[k].reviewedAt),
        p,
        recalled: list[k].rating > 1,
      });
    }
  }
  return samples;
}
