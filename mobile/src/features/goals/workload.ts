// Workload forecast for a study goal (Phase 7B P3). Pure: no database or React.
// Answers a learner's question before they commit: "how many minutes a day will this take?"
// New cards follow the goal's daily plan (planGoal's spreading); every card already started
// is stepped through FSRS as if answered "Good" each time it is due, plus an allowance for
// the cards that will be forgotten (1 − retention of reviews).
import { reviewRecalled, type Progress } from '@/features/study/scheduler';

import {
  addDays,
  daysBetween,
  fromDayKey,
  newCardDaysLeft,
  toDayKey,
  type DayKey,
} from './goalPlan';

/** How fast this learner studies. */
export type Pace = {
  /** Seconds per answer (one tap on a grade). */
  secondsPerAnswer: number;
  /** Answers a new card takes on its first day (learning steps). */
  answersPerNewCard: number;
};

export const DEFAULT_PACE: Pace = { secondsPerAnswer: 8, answersPerNewCard: 3 };

/** One answer from the history. */
export type PastAnswer = { cardId: string; at: Date; stateBefore: number };

/** Answers this close together are in one sitting; longer gaps are breaks, not thinking time. */
const SAME_SITTING_MS = 2 * 60_000;
const MIN_GAPS = 20;
const MIN_NEW_CARDS = 5;

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * The learner's pace from recent answers; each number falls back to the default until there
 * is enough history (20 answer gaps / 5 new cards).
 */
export function estimatePace(answers: readonly PastAnswer[]): Pace {
  const sorted = [...answers].sort((a, b) => a.at.getTime() - b.at.getTime());

  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i].at.getTime() - sorted[i - 1].at.getTime();
    if (gap > 0 && gap <= SAME_SITTING_MS) gaps.push(gap / 1000);
  }
  const secondsPerAnswer =
    gaps.length >= MIN_GAPS ? clamp(median(gaps), 2, 60) : DEFAULT_PACE.secondsPerAnswer;

  // A card's answer with stateBefore 0 is its first; count its answers that same day.
  const firstDay = new Map<string, DayKey>();
  for (const a of sorted) {
    if (a.stateBefore === 0 && !firstDay.has(a.cardId)) firstDay.set(a.cardId, toDayKey(a.at));
  }
  const perCard = new Map<string, number>();
  for (const a of sorted) {
    if (firstDay.get(a.cardId) === toDayKey(a.at)) {
      perCard.set(a.cardId, (perCard.get(a.cardId) ?? 0) + 1);
    }
  }
  const counts = [...perCard.values()];
  const answersPerNewCard =
    counts.length >= MIN_NEW_CARDS
      ? clamp(counts.reduce((sum, n) => sum + n, 0) / counts.length, 1, 10)
      : DEFAULT_PACE.answersPerNewCard;

  return { secondsPerAnswer, answersPerNewCard };
}

export type WorkloadInput = {
  now: Date;
  /** The plan's first day (today for a goal not yet saved). */
  startedOn: DayKey;
  /** The goal's last day (included). */
  deadline: DayKey;
  /** Goal cards never studied. */
  notStarted: number;
  /** Goal cards first studied today (they count toward today's new cards). */
  startedToday: number;
  /** Every started card of the language: their reviews share the learner's day. */
  started: readonly Progress[];
  retention: number;
  pace: Pace;
};

export type DayForecast = {
  day: DayKey;
  newCards: number;
  /** Answers to cards met on earlier days (reviews and leftover learning steps), not counting
   * the overdue backlog (see WorkloadForecast.overdue). */
  reviews: number;
  /** Expected answers in all, with the forgetting allowance. */
  answers: number;
  /** Minutes, rounded up. */
  minutes: number;
};

export type WorkloadForecast = {
  days: DayForecast[];
  totalMinutes: number;
  /** The day with the most minutes (the first such day), or null without days. */
  busiest: DayForecast | null;
  /**
   * Reviews already overdue before today: a one-off catch-up, not part of the goal's daily
   * load (otherwise a backlog would make every goal look impossible). Studied today first.
   */
  overdue: { reviews: number; answers: number; minutes: number };
};

/** A forgotten review costs about this many more answers ("Again", then relearning). */
const LAPSE_EXTRA_ANSWERS = 2;
/** Safety cap: a card is never answered more often than this in one simulated day. */
const MAX_ANSWERS_PER_DAY = 20;
const REVIEW = 2;

const freshCard = (at: Date): Progress => ({
  due: at,
  stability: 0,
  difficulty: 0,
  scheduledDays: 0,
  learningSteps: 0,
  reps: 0,
  lapses: 0,
  state: 0,
  lastReview: null,
});

/** When the learner is assumed to study on `day`: now for today, midday on later days. */
function studyTime(day: DayKey, today: DayKey, now: Date): Date {
  if (day === today) return now;
  const midday = fromDayKey(day)!;
  midday.setHours(12);
  return midday;
}

/** Reviews and expected answers per day index (0 = today), and today's overdue backlog. */
type Load = {
  reviews: number[];
  answers: number[];
  overdueReviews: number;
  overdueAnswers: number;
};
const emptyLoad = (days: number): Load => ({
  reviews: new Array<number>(days).fill(0),
  answers: new Array<number>(days).fill(0),
  overdueReviews: 0,
  overdueAnswers: 0,
});

/**
 * What can be worked out once and reused for many goals with the same learner, day and
 * memory target (the feasibility search tries many deadlines and card counts).
 */
export type WorkloadContext = {
  input: WorkloadInput;
  today: DayKey;
  /** Days covered from today. */
  horizon: number;
  /** Each day's key and assumed study time, by day index. */
  dayKeys: DayKey[];
  studyTimes: Date[];
  /** Reviews of the cards already started: the same whatever the goal. */
  startedLoad: Load;
  /**
   * One new card's later reviews when first studied on day index i (all such cards are
   * alike), as the few days it comes back on.
   */
  newCardLoads: Map<number, { day: number; reviews: number; answers: number }[]>;
};

/**
 * Steps one card through its "Good" answers from day index `first` to the horizon, jumping
 * from one due day to the next (a card is answered when due, or today if overdue). A new
 * card's first-day answers are recorded too, but only later days are read for it (its first
 * day is costed by the pace).
 */
function simulate(ctx: WorkloadContext, start: Progress, first: number, into: Load) {
  const { today, horizon, input, studyTimes } = ctx;
  let progress = start;
  let i = first;
  let answeredOnDay = 0;
  // Due before today: today's answers to it are the backlog.
  const overdue = first === 0 && toDayKey(start.due) < today && start.state !== 0;
  while (true) {
    const dueIndex = Math.max(i, daysBetween(today, toDayKey(progress.due)));
    if (dueIndex !== i) answeredOnDay = 0;
    i = dueIndex;
    if (i >= horizon) return;
    if (answeredOnDay >= MAX_ANSWERS_PER_DAY) {
      i++; // safety: move on to the next day
      answeredOnDay = 0;
      continue;
    }
    const at = studyTimes[i];
    const when = progress.due > at ? progress.due : at;
    const wasReview = progress.state === REVIEW;
    // "Good" (the scheduler's own result; reviewRecalled is its fast path).
    progress = reviewRecalled(progress, when, input.retention);
    answeredOnDay++;
    const answers = 1 + (wasReview ? (1 - input.retention) * LAPSE_EXTRA_ANSWERS : 0);
    if (overdue && i === 0) {
      into.overdueReviews++;
      into.overdueAnswers += answers;
      continue;
    }
    into.reviews[i]++;
    into.answers[i] += answers;
  }
}

/** Prepares forecasts for deadlines up to `horizon` days from today (today = 1). */
export function createWorkloadContext(input: WorkloadInput, horizon: number): WorkloadContext {
  const today = toDayKey(input.now);
  const days = Math.max(0, horizon);
  const dayKeys = Array.from({ length: days }, (_, i) => addDays(today, i));
  const ctx: WorkloadContext = {
    input,
    today,
    horizon: days,
    dayKeys,
    studyTimes: dayKeys.map((day) => studyTime(day, today, input.now)),
    startedLoad: emptyLoad(Math.max(0, horizon)),
    newCardLoads: new Map(),
  };
  for (const progress of input.started) simulate(ctx, progress, 0, ctx.startedLoad);
  return ctx;
}

function newCardLoad(ctx: WorkloadContext, first: number) {
  let entries = ctx.newCardLoads.get(first);
  if (!entries) {
    const load = emptyLoad(ctx.horizon);
    simulate(ctx, freshCard(ctx.studyTimes[first]), first, load);
    // Its first day is costed by the pace; only later days count.
    entries = [];
    for (let day = first + 1; day < ctx.horizon; day++) {
      if (load.reviews[day] > 0) {
        entries.push({ day, reviews: load.reviews[day], answers: load.answers[day] });
      }
    }
    ctx.newCardLoads.set(first, entries);
  }
  return entries;
}

/** The forecast for a goal within the context's horizon (the deadline may not be beyond it). */
export function forecastInContext(
  ctx: WorkloadContext,
  goal: Pick<WorkloadInput, 'startedOn' | 'deadline' | 'notStarted' | 'startedToday'>,
): WorkloadForecast {
  const { today, input } = ctx;
  const dayCount = daysBetween(today, goal.deadline) + 1;
  const none = { reviews: 0, answers: 0, minutes: 0 };
  if (dayCount <= 0) return { days: [], totalMinutes: 0, busiest: null, overdue: none };
  if (dayCount > ctx.horizon)
    throw new Error(`Deadline beyond the forecast horizon: ${goal.deadline}`);

  // New cards: the same spreading as the daily plan (today's target includes the cards
  // already started today).
  let notStarted = goal.notStarted;
  const newCards: number[] = [];
  for (let i = 0; i < dayCount; i++) {
    const doneToday = i === 0 ? goal.startedToday : 0;
    const target = Math.ceil(
      (notStarted + doneToday) / newCardDaysLeft(goal.startedOn, goal.deadline, ctx.dayKeys[i]),
    );
    const count = Math.min(notStarted, Math.max(0, target - doneToday));
    newCards.push(count);
    notStarted -= count;
  }

  const reviewsOn = ctx.startedLoad.reviews.slice(0, dayCount);
  const answersOn = ctx.startedLoad.answers.slice(0, dayCount);
  for (let first = 0; first < dayCount; first++) {
    if (newCards[first] === 0) continue;
    answersOn[first] += newCards[first] * input.pace.answersPerNewCard;
    for (const entry of newCardLoad(ctx, first)) {
      if (entry.day >= dayCount) break;
      reviewsOn[entry.day] += newCards[first] * entry.reviews;
      answersOn[entry.day] += newCards[first] * entry.answers;
    }
  }

  const days: DayForecast[] = [];
  for (let i = 0; i < dayCount; i++) {
    const reviews = reviewsOn[i];
    const answers = answersOn[i];
    days.push({
      day: ctx.dayKeys[i],
      newCards: newCards[i],
      reviews,
      answers,
      minutes: Math.ceil((answers * input.pace.secondsPerAnswer) / 60),
    });
  }

  const busiest = days.reduce<DayForecast | null>(
    (most, d) => (most === null || d.minutes > most.minutes ? d : most),
    null,
  );
  const { overdueReviews, overdueAnswers } = ctx.startedLoad;
  return {
    days,
    totalMinutes: days.reduce((sum, d) => sum + d.minutes, 0),
    busiest,
    overdue: {
      reviews: overdueReviews,
      answers: overdueAnswers,
      minutes: Math.ceil((overdueAnswers * input.pace.secondsPerAnswer) / 60),
    },
  };
}

/** Day by day, from today to the deadline: new cards, reviews and minutes. */
export function forecastWorkload(input: WorkloadInput): WorkloadForecast {
  const dayCount = daysBetween(toDayKey(input.now), input.deadline) + 1;
  return forecastInContext(createWorkloadContext(input, dayCount), input);
}
