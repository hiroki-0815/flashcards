// Workload forecast for a study goal (Phase 7B P3). Pure: no database or React.
// Answers a learner's question before they commit: "how many minutes a day will this take?"
// New cards follow the goal's daily plan (planGoal's spreading); every card already started
// is stepped through FSRS as if answered "Good" each time it is due, plus an allowance for
// the cards that will be forgotten (1 − retention of reviews).
import { review, type Progress } from '@/features/study/scheduler';

import { addDays, daysBetween, fromDayKey, newCardDaysLeft, toDayKey, type DayKey } from './goalPlan';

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
  /** Answers to cards met on earlier days (reviews and leftover learning steps). */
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

/** Day by day, from today to the deadline: new cards, reviews and minutes. */
export function forecastWorkload(input: WorkloadInput): WorkloadForecast {
  const { now, deadline, retention, pace } = input;
  const today = toDayKey(now);
  const dayCount = daysBetween(today, deadline) + 1;
  if (dayCount <= 0) return { days: [], totalMinutes: 0, busiest: null };

  // Cards being simulated; `firstDay` marks a new card on its first day (its cost is the pace).
  const cards: { progress: Progress; firstDay: DayKey | null }[] = input.started.map(
    (progress) => ({ progress, firstDay: null }),
  );
  let notStarted = input.notStarted;
  const days: DayForecast[] = [];

  for (let i = 0; i < dayCount; i++) {
    const day = addDays(today, i);
    const at = studyTime(day, today, now);
    // New cards: the same spreading as the daily plan (today's target includes the cards
    // already started today).
    const target = Math.ceil(
      (notStarted + (i === 0 ? input.startedToday : 0)) /
        newCardDaysLeft(input.startedOn, deadline, day),
    );
    const newCards = Math.min(notStarted, Math.max(0, target - (i === 0 ? input.startedToday : 0)));
    notStarted -= newCards;
    for (let n = 0; n < newCards; n++) cards.push({ progress: freshCard(at), firstDay: day });

    let reviews = 0;
    let answers = newCards * pace.answersPerNewCard;
    for (const card of cards) {
      for (let k = 0; k < MAX_ANSWERS_PER_DAY && toDayKey(card.progress.due) <= day; k++) {
        const when = card.progress.due > at ? card.progress.due : at;
        const wasReview = card.progress.state === REVIEW;
        card.progress = review(card.progress, 'good', when, retention).progress;
        if (card.firstDay === day) continue; // counted in answersPerNewCard
        reviews++;
        answers += 1 + (wasReview ? (1 - retention) * LAPSE_EXTRA_ANSWERS : 0);
      }
    }
    days.push({
      day,
      newCards,
      reviews,
      answers,
      minutes: Math.ceil((answers * pace.secondsPerAnswer) / 60),
    });
  }

  const busiest = days.reduce<DayForecast | null>(
    (most, d) => (most === null || d.minutes > most.minutes ? d : most),
    null,
  );
  return { days, totalMinutes: days.reduce((sum, d) => sum + d.minutes, 0), busiest };
}
