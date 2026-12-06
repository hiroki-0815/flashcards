// Phase 7B P3: the workload forecast. Requirements (development plan, P3): new cards follow
// the daily plan (the last fifth of the days is for reviews only); every started card's
// reviews are stepped through FSRS answering "Good"; forgotten reviews add (1 − retention) ×
// a few answers; minutes come from the learner's pace (history, else 8 s and 3 answers per
// new card); the busiest day is reported. Dates are local days (tests run in Tokyo and UTC).
import { review, type Progress } from '@/features/study/scheduler';

import { addDays, toDayKey } from './goalPlan';
import {
  DEFAULT_PACE,
  estimatePace,
  forecastWorkload,
  type PastAnswer,
  type WorkloadInput,
} from './workload';

const NOW = new Date(2026, 11, 4, 8, 0); // Dec 4, 08:00 local
const today = toDayKey(NOW);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, 4 + day, hour, minute);

/** A learned card (Review state) with its next review moved to `due`. */
function learnedCard(due: Date): Progress {
  let p: Progress = {
    due: at(-30, 8),
    stability: 0,
    difficulty: 0,
    scheduledDays: 0,
    learningSteps: 0,
    reps: 0,
    lapses: 0,
    state: 0,
    lastReview: null,
  };
  for (let i = 0; i < 6 && p.state !== 2; i++) p = review(p, 'good', p.due).progress;
  expect(p.state).toBe(2);
  return { ...p, due };
}

const input = (over: Partial<WorkloadInput> = {}): WorkloadInput => ({
  now: NOW,
  startedOn: today,
  deadline: addDays(today, 13),
  notStarted: 0,
  startedToday: 0,
  started: [],
  retention: 0.9,
  pace: DEFAULT_PACE,
  ...over,
});

describe('the 50-card / 14-day example', () => {
  const forecast = forecastWorkload(input({ notStarted: 50 }));

  test('covers today through the deadline, one entry a day', () => {
    expect(forecast.days.map((d) => d.day)).toEqual(
      Array.from({ length: 14 }, (_, i) => addDays(today, i)),
    );
  });

  test('every card is started, all within the first 12 days; the last 2 are reviews only', () => {
    expect(forecast.days.reduce((sum, d) => sum + d.newCards, 0)).toBe(50);
    expect(forecast.days.slice(12).map((d) => d.newCards)).toEqual([0, 0]);
    expect(forecast.days[0].newCards).toBe(5); // ceil(50 / 12)
  });

  test('cards met earlier come back as reviews, also in the final review-only days', () => {
    expect(forecast.days[0].reviews).toBe(0);
    expect(forecast.days.slice(12).reduce((sum, d) => sum + d.reviews, 0)).toBeGreaterThan(0);
  });

  test('minutes follow the default pace: 5 new cards × 3 answers × 8 s = 2 minutes (rounded up)', () => {
    expect(forecast.days[0]).toMatchObject({ answers: 15, minutes: 2 });
  });

  test('the busiest day is the day with the most minutes', () => {
    const most = Math.max(...forecast.days.map((d) => d.minutes));
    expect(forecast.busiest!.minutes).toBe(most);
    expect(forecast.busiest!.day).toBe(forecast.days.find((d) => d.minutes === most)!.day);
    expect(forecast.totalMinutes).toBe(forecast.days.reduce((sum, d) => sum + d.minutes, 0));
  });

  test('the same input always gives the same numbers', () => {
    expect(forecastWorkload(input({ notStarted: 50 }))).toEqual(forecast);
  });
});

test('twice the cards, spread the same way, bring twice the reviews', () => {
  const reviews = (notStarted: number) =>
    forecastWorkload(input({ notStarted })).days.map((d) => d.reviews);
  // 12 or 24 cards over 12 days for new cards: 1 or 2 a day, each reviewed alike.
  expect(reviews(24)).toEqual(reviews(12).map((n) => n * 2));
  expect(reviews(12).some((n) => n > 0)).toBe(true);
});

test("cards already started today count toward today's new cards", () => {
  const forecast = forecastWorkload(input({ notStarted: 45, startedToday: 5 }));
  expect(forecast.days[0].newCards).toBe(0);
  expect(forecast.days.reduce((sum, d) => sum + d.newCards, 0)).toBe(45);
});

test('a plan set days ago keeps its own review-only days', () => {
  // Set 4 days ago for 14 days: new cards on plan days 1–12, so on today (day 5) and the 7
  // days after; the last 2 days are reviews only. 30 cards over 8 days, the rest each day.
  const forecast = forecastWorkload(
    input({ notStarted: 30, startedOn: addDays(today, -4), deadline: addDays(today, 9) }),
  );
  const newCards = forecast.days.map((d) => d.newCards);
  expect(newCards.slice(8)).toEqual([0, 0]);
  expect(newCards.reduce((a, b) => a + b, 0)).toBe(30);
  expect(Math.max(...newCards) - Math.min(...newCards.slice(0, 8))).toBeLessThanOrEqual(1);
});

test("studying late: a new card's next step after midnight is tomorrow's review", () => {
  const lateNight = new Date(2026, 11, 4, 23, 55);
  const forecast = forecastWorkload(
    input({ now: lateNight, notStarted: 1, deadline: addDays(today, 1) }),
  );
  expect(forecast.days[0].newCards).toBe(1);
  expect(forecast.days[1].reviews).toBeGreaterThanOrEqual(1);
});

test('a deadline today puts every new card on today', () => {
  const forecast = forecastWorkload(input({ notStarted: 7, deadline: today }));
  expect(forecast.days).toHaveLength(1);
  expect(forecast.days[0].newCards).toBe(7);
});

test('a deadline already past gives no days', () => {
  expect(forecastWorkload(input({ notStarted: 7, deadline: addDays(today, -1) }))).toEqual({
    days: [],
    totalMinutes: 0,
    busiest: null,
    overdue: { reviews: 0, answers: 0, minutes: 0 },
  });
});

describe('reviews of cards already started', () => {
  test('a card due today counts today; one due in 3 days on that day; one after the deadline not at all', () => {
    const forecast = forecastWorkload(
      input({
        deadline: addDays(today, 5),
        started: [learnedCard(at(0, 10)), learnedCard(at(3, 9)), learnedCard(at(30, 9))],
      }),
    );
    expect(forecast.days.map((d) => d.reviews)).toEqual([1, 0, 0, 1, 0, 0]);
  });

  test('reviews overdue from before today are a separate catch-up, not part of the daily load', () => {
    const forecast = forecastWorkload(
      input({
        deadline: addDays(today, 5),
        started: [learnedCard(at(-2, 9)), learnedCard(at(-1, 23))],
      }),
    );
    expect(forecast.days.map((d) => d.reviews)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(forecast.overdue.reviews).toBe(2);
    expect(forecast.overdue.answers).toBeCloseTo(2.4); // 2 × (1 + 0.1 × 2)
    expect(forecast.overdue.minutes).toBe(1); // 2.4 × 8 s, rounded up
  });

  test('the local day decides: due 23:30 is today, due 00:10 is tomorrow', () => {
    const forecast = forecastWorkload(
      input({
        deadline: addDays(today, 1),
        started: [learnedCard(at(0, 23, 30)), learnedCard(at(1, 0, 10))],
      }),
    );
    expect(forecast.days.map((d) => d.reviews)).toEqual([1, 1]);
  });

  test('a forgotten-review allowance: one review costs 1 + (1 − retention) × 2 answers', () => {
    const one = (retention: number) =>
      forecastWorkload(input({ deadline: today, retention, started: [learnedCard(at(0, 7))] }))
        .days[0].answers;
    expect(one(0.9)).toBeCloseTo(1.2);
    expect(one(0.95)).toBeCloseTo(1.1);
  });

  test('a higher memory target brings more reviews over a month', () => {
    const month = (retention: number) =>
      forecastWorkload(
        input({ notStarted: 40, deadline: addDays(today, 29), retention }),
      ).days.reduce((sum, d) => sum + d.reviews, 0);
    expect(month(0.95)).toBeGreaterThan(month(0.9));
  });

  test('the cards passed in are not changed', () => {
    const card = learnedCard(at(-1, 9));
    const copy = structuredClone(card);
    forecastWorkload(input({ started: [card] }));
    expect(card).toEqual(copy);
  });
});

test('a faster learner needs fewer minutes; one answer still counts as a minute', () => {
  const minutes = (secondsPerAnswer: number) =>
    forecastWorkload(input({ notStarted: 50, pace: { secondsPerAnswer, answersPerNewCard: 3 } }))
      .totalMinutes;
  expect(minutes(4)).toBeLessThan(minutes(8));
  const single = forecastWorkload(
    input({ deadline: today, started: [learnedCard(at(0, 7))], retention: 1 }),
  );
  expect(single.days[0].minutes).toBe(1);
});

describe('pace from history', () => {
  /** `count` answers to different cards, `gapSec` apart, starting at `start`. */
  const sitting = (
    count: number,
    gapSec: number,
    start = at(-1, 8),
    stateBefore = 2,
  ): PastAnswer[] =>
    Array.from({ length: count }, (_, i) => ({
      cardId: `c${start.getTime()}-${i}`,
      at: new Date(start.getTime() + i * gapSec * 1000),
      stateBefore,
    }));

  test('without history the defaults are used (8 s, 3 answers per new card)', () => {
    expect(estimatePace([])).toEqual(DEFAULT_PACE);
  });

  test('seconds per answer: the typical gap between answers in a sitting, once there are 20 gaps', () => {
    expect(estimatePace(sitting(20, 6)).secondsPerAnswer).toBe(DEFAULT_PACE.secondsPerAnswer); // 19 gaps
    expect(estimatePace(sitting(21, 6)).secondsPerAnswer).toBe(6);
  });

  test('breaks between sittings are not thinking time', () => {
    const answers = [
      ...sitting(15, 5, at(-3, 8)),
      ...sitting(15, 5, at(-2, 8)),
      ...sitting(15, 5, at(-1, 20)),
    ];
    expect(estimatePace(answers).secondsPerAnswer).toBe(5);
  });

  test('many single answers through the day do not count their gaps as thinking time', () => {
    const answers = [
      ...Array.from({ length: 21 }, (_, i) => sitting(2, 5, at(-3, 6, i * 2))).flat(), // 21 gaps of 5 s
      ...Array.from({ length: 30 }, (_, i) => sitting(1, 5, at(-2, 8, i * 10))).flat(), // 10 min apart
    ];
    expect(estimatePace(answers).secondsPerAnswer).toBe(5);
  });

  test('a few slow answers do not drag the pace (typical, not average)', () => {
    const answers = sitting(30, 5);
    answers.push({
      cardId: 'slow',
      at: new Date(answers[29].at.getTime() + 110_000),
      stateBefore: 2,
    });
    expect(estimatePace(answers).secondsPerAnswer).toBe(5);
  });

  test('answers in the wrong order are sorted first', () => {
    expect(estimatePace(sitting(25, 7).reverse()).secondsPerAnswer).toBe(7);
  });

  test('answers per new card: same-day answers after its first, once 5 new cards are known', () => {
    const newCard = (id: string, day: number, times: number): PastAnswer[] =>
      Array.from({ length: times }, (_, i) => ({
        cardId: id,
        at: at(day, 9, i * 10),
        stateBefore: i === 0 ? 0 : 1,
      }));
    const later = (id: string): PastAnswer => ({ cardId: id, at: at(-1, 9), stateBefore: 2 });
    const five = ['a', 'b', 'c', 'd', 'e'].flatMap((id) => [...newCard(id, -5, 4), later(id)]);
    expect(estimatePace(five).answersPerNewCard).toBe(4);
    expect(estimatePace(five.filter((a) => a.cardId !== 'e')).answersPerNewCard).toBe(
      DEFAULT_PACE.answersPerNewCard,
    );
  });

  test('a card first answered at 23:59 and again at 00:01 had one answer on its first day', () => {
    const cards = ['a', 'b', 'c', 'd', 'e'].flatMap((id): PastAnswer[] => [
      { cardId: id, at: at(-2, 23, 59), stateBefore: 0 },
      { cardId: id, at: at(-1, 0, 1), stateBefore: 1 },
    ]);
    expect(estimatePace(cards).answersPerNewCard).toBe(1);
  });

  test('implausible paces are kept within sensible bounds', () => {
    expect(estimatePace(sitting(30, 1)).secondsPerAnswer).toBe(2);
  });
});
