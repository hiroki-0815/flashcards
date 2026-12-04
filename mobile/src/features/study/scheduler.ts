// Spaced repetition (FSRS via ts-fsrs 5): pure functions, no database or React.
// Progress is stored in review_states with the same fields ts-fsrs uses (snake_case there).
import {
  fsrs,
  generatorParameters,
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

// No fuzz: the same answer always gives the same date, which keeps behavior predictable.
const scheduler = fsrs(generatorParameters({ enable_fuzz: false, enable_short_term: true }));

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

/** Progress after answering `grade` at `now`, and the record of that answer. Inputs are not changed. */
export function review(
  progress: Progress,
  grade: ReviewGrade,
  now: Date,
): { progress: Progress; record: ReviewRecord } {
  const { card } = scheduler.next(toFsrs(progress, now), now, RATING[grade]);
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

/** When the card would come back for each answer, e.g. to label the answer buttons. */
export function nextDueDates(progress: Progress, now: Date): Record<ReviewGrade, Date> {
  const dates = {} as Record<ReviewGrade, Date>;
  for (const grade of GRADES) dates[grade] = review(progress, grade, now).progress.due;
  return dates;
}
