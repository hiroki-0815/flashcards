// Spaced repetition (FSRS via ts-fsrs 5): pure functions, no database or React.
// Progress is stored in review_states with the same fields ts-fsrs uses (snake_case there).
import {
  computeDecayFactor,
  fsrs,
  generatorParameters,
  get_fuzz_range,
  Rating,
  State,
  type Card as FsrsCard,
  type Grade,
} from 'ts-fsrs';

/** The four answers a learner can give after seeing the back of a card. */
export const GRADES = ['again', 'hard', 'good', 'easy'] as const;
export type ReviewGrade = (typeof GRADES)[number];

/** A card's learning progress (one review_states row, without its ids). */
export type Progress = {
  due: Date;
  stability: number;
  difficulty: number;
  scheduledDays: number;
  learningSteps: number;
  /** How many times the card was answered (every grade counts). */
  reps: number;
  /** How many times it was forgotten after being learned. */
  lapses: number;
  /** 0 New, 1 Learning, 2 Review, 3 Relearning. */
  state: number;
  lastReview: Date | null;
};

/** One answer, kept forever in the review history (review_logs). */
export type ReviewRecord = {
  grade: ReviewGrade;
  /** The card's state and due date before this answer. */
  stateBefore: number;
  dueBefore: Date;
  /** Memory values after this answer. */
  stability: number;
  difficulty: number;
  scheduledDays: number;
  reviewedAt: Date;
};

const RATING: Record<ReviewGrade, Grade> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

/** FSRS's desired retention (chance of recalling a card when it is due) unless set otherwise. */
export const DEFAULT_RETENTION = 0.9;

// One scheduler per desired retention (there are only a few). With FSRS's fuzz (2026-12-08):
// intervals of 3 days or more vary by a few percent, so words studied together don't all come
// due (and lapse) on the same day. The variation is seeded from the answer's time and the
// card's values (ts-fsrs's default), so the same answer at the same moment always gives the
// same date: tests and forecasts stay reproducible. Saved due dates are not changed; a card
// gets a fuzzed date the next time it is answered.
// Forecasts can ask for the central (unfuzzed) intervals: one simulated card that stands for
// many alike (a day's new words planned together) follows the path their fuzzed dates spread
// around, instead of moving them all by one card's fuzz.
const schedulers = new Map<string, ReturnType<typeof fsrs>>();
function schedulerFor(retention: number, fuzz = true) {
  const key = `${retention}:${fuzz}`;
  let scheduler = schedulers.get(key);
  if (!scheduler) {
    scheduler = fsrs(
      generatorParameters({
        enable_fuzz: fuzz,
        enable_short_term: true,
        request_retention: retention,
      }),
    );
    schedulers.set(key, scheduler);
  }
  return scheduler;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function toFsrs(progress: Progress, now: Date): FsrsCard {
  // A last answer "after" now means the clock went backwards (flying west, a manual change).
  // ts-fsrs rejects negative time, so count it as answered just now instead of failing.
  const last = progress.lastReview && progress.lastReview > now ? now : progress.lastReview;
  return {
    due: progress.due,
    stability: progress.stability,
    difficulty: progress.difficulty,
    // Deprecated in ts-fsrs 5 (it computes this itself); filled for completeness.
    elapsed_days: last ? Math.max(0, Math.floor((now.getTime() - last.getTime()) / DAY_MS)) : 0,
    scheduled_days: progress.scheduledDays,
    learning_steps: progress.learningSteps,
    reps: progress.reps,
    lapses: progress.lapses,
    state: progress.state as State,
    last_review: last ?? undefined,
  };
}

function fromFsrs(card: FsrsCard): Progress {
  return {
    due: card.due,
    stability: card.stability,
    difficulty: card.difficulty,
    scheduledDays: card.scheduled_days,
    learningSteps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    lastReview: card.last_review ?? null,
  };
}

/**
 * Progress after answering `grade` at `now`, and the record of that answer. Inputs are not
 * changed. `retention`: the memory target; higher means shorter intervals (more reviews).
 * `fuzz: false` (forecasts only): the central interval, without FSRS's fuzz.
 */
export function review(
  progress: Progress,
  grade: ReviewGrade,
  now: Date,
  retention: number = DEFAULT_RETENTION,
  { fuzz = true }: { fuzz?: boolean } = {},
): { progress: Progress; record: ReviewRecord } {
  const { card } = schedulerFor(retention, fuzz).next(toFsrs(progress, now), now, RATING[grade]);
  return {
    progress: fromFsrs(card),
    record: {
      grade,
      stateBefore: progress.state,
      dueBefore: progress.due,
      stability: card.stability,
      difficulty: card.difficulty,
      scheduledDays: card.scheduled_days,
      reviewedAt: now,
    },
  };
}

// ---- Fast paths for forecasts ----------------------------------------------------------------
// Forecasts step thousands of cards through many simulated months; ts-fsrs's full `next` costs
// ~10 µs (it works out all four answers and builds logs). These compute the same result for the
// two cases forecasts need most, from the same scheduler and parameters; scheduler.test.ts
// checks they equal `review` and `predictRecall` exactly.

const DAY_INDEX = (d: Date) => Math.floor(d.getTime() / DAY_MS);

/**
 * `review(progress, 'good', now, retention).progress` for a card in long-term review (other
 * stages go through `review`): FSRS's Review-stage "Good", as ts-fsrs computes it.
 */
export function reviewRecalled(progress: Progress, now: Date, retention: number): Progress {
  if (progress.state !== State.Review || !progress.lastReview) {
    return review(progress, 'good', now, retention).progress;
  }
  const algorithm = schedulerFor(retention);
  // The fuzz seed ts-fsrs uses for this answer (DefaultInitSeedStrategy: the answer's time, the
  // count of answers including this one, and difficulty × stability before it).
  algorithm.seed = `${now.getTime()}_${progress.reps + 1}_${progress.difficulty * progress.stability}`;
  const last = progress.lastReview > now ? now : progress.lastReview;
  // Whole calendar days (UTC), as ts-fsrs counts the time since the last answer.
  const t = DAY_INDEX(now) - DAY_INDEX(last);
  const memory = { difficulty: progress.difficulty, stability: progress.stability };
  const r = algorithm.forgetting_curve(t, progress.stability);
  const good = algorithm.next_state(memory, t, Rating.Good, r);
  const hard = algorithm.next_state(memory, t, Rating.Hard, r);
  const goodDays = algorithm.next_interval(good.stability, t);
  // ts-fsrs keeps Good's interval past Hard's: one day more when the fuzzed Hard interval
  // reaches it. Its largest possible value needs no seeded generator (the costly part of a
  // forecast), so the fuzzed value is only drawn when it could reach Good's.
  const hardPlain = schedulerFor(retention, false).next_interval(hard.stability, t);
  const hardMost =
    hardPlain < 2.5
      ? hardPlain
      : get_fuzz_range(hardPlain, t, algorithm.parameters.maximum_interval).max_ivl;
  const hardDays =
    hardMost < goodDays ? hardMost : Math.min(algorithm.next_interval(hard.stability, t), goodDays);
  const days = Math.max(goodDays, hardDays + 1);
  return {
    due: new Date(now.getTime() + days * DAY_MS),
    stability: good.stability,
    difficulty: good.difficulty,
    scheduledDays: days,
    learningSteps: 0,
    reps: progress.reps + 1,
    lapses: progress.lapses,
    state: State.Review,
    lastReview: now,
  };
}

/**
 * The first whole number of days after the last answer at which `recallAt` falls below
 * `threshold`, for this stability. Worked out from the forgetting curve, then confirmed with the
 * scheduler's own curve (the same numbers `recallAt` uses).
 */
export function daysUntilRecallBelow(stability: number, threshold: number): number {
  const algorithm = schedulerFor(DEFAULT_RETENTION);
  const s = +stability.toFixed(8);
  const { decay, factor } = computeDecayFactor(algorithm.parameters.w);
  let t = Math.max(0, Math.floor((s * (Math.pow(threshold, 1 / decay) - 1)) / factor));
  for (let k = 0; k < 50 && algorithm.forgetting_curve(t, s) >= threshold; k++) t++;
  for (let k = 0; k < 50 && t > 0 && algorithm.forgetting_curve(t - 1, s) < threshold; k++) t--;
  return t;
}

/** `predictRecall(progress, at)` from just what it reads: same result, without building a card. */
export function recallAt(
  progress: Pick<Progress, 'state' | 'stability' | 'lastReview'>,
  at: Date,
): number {
  if (!progress.lastReview || progress.state === State.New) return 0;
  const last = progress.lastReview > at ? at : progress.lastReview;
  const t = Math.max(Math.floor((at.getTime() - last.getTime()) / DAY_MS), 0);
  return schedulerFor(DEFAULT_RETENTION).forgetting_curve(t, +progress.stability.toFixed(8));
}

/**
 * The chance (0–1) the learner still recalls the card at `at`, by FSRS's forgetting curve.
 * 0 for a card never studied. Does not depend on the memory target.
 */
export function predictRecall(progress: Progress, at: Date): number {
  if (!progress.lastReview) return 0;
  return schedulerFor(DEFAULT_RETENTION).get_retrievability(toFsrs(progress, at), at, false);
}

/** When the card would come back for each answer, e.g. to label the answer buttons. */
export function nextDueDates(
  progress: Progress,
  now: Date,
  retention: number = DEFAULT_RETENTION,
): Record<ReviewGrade, Date> {
  const dates = {} as Record<ReviewGrade, Date>;
  for (const grade of GRADES) dates[grade] = review(progress, grade, now, retention).progress.due;
  return dates;
}
