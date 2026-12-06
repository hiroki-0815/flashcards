// C9 recovery-first, step 1: the adaptive plan (pure). Requirements (approved 2026-12-06):
// keep the learner's minutes (never more on any day) and every word of the goal; reviews that
// are due come first, most overdue first, and a review that doesn't fit waits, never dropped;
// new words start only with room left, counting their own reviews over the coming days; fewer
// new words when reviews rise again, more when they fall; a finish date only when every word
// starts within the horizon, otherwise none (the plan still goes on). Dates are local days.
import { review, type Progress } from '@/features/study/scheduler';

import {
  dueCardAnswers,
  dueInOrder,
  fitInOrder,
  forecastAdaptive,
  newWordsThatFit,
  type AdaptiveInput,
} from './adaptivePlan';
import { addDays, toDayKey } from './goalPlan';
import { DEFAULT_PACE } from './workload';

const NOW = new Date(2026, 11, 6, 8, 0); // Sun Dec 6, 08:00 local
const today = toDayKey(NOW);
const at = (day: number, hour = 12) => new Date(2026, 11, 6 + day, hour);
/** 10 min a day at 8 s an answer. */
const BUDGET_10 = (10 * 60) / DEFAULT_PACE.secondsPerAnswer; // 75 answers

/** A learned card (Review state) with its next review moved to `due`. */
function learnedCard(due: Date): Progress {
  let p: Progress = {
    due: at(-60, 8),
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
const learned = (n: number, due: Date) => Array.from({ length: n }, () => learnedCard(due));

const input = (over: Partial<AdaptiveInput> = {}): AdaptiveInput => ({
  now: NOW,
  started: [],
  notStarted: 0,
  answeredToday: 0,
  minutesPerDay: 10,
  pace: DEFAULT_PACE,
  retention: 0.9,
  horizon: 120,
  ...over,
});
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe("today's new words (the rule the forecast and the daily list share)", () => {
  const base = {
    budget: 75,
    answeredToday: 0,
    dueToday: 0,
    upcoming: [],
    firstDayAnswers: 3,
    laterAnswers: [],
    wordsLeft: 1000,
  };

  test('as many as fit the time left after every due review', () => {
    expect(newWordsThatFit({ ...base, dueToday: 60 })).toBe(5); // 15 answers left, 3 each
    expect(newWordsThatFit({ ...base, dueToday: 0 })).toBe(25);
  });

  test('none while due reviews fill or exceed the day (never negative)', () => {
    expect(newWordsThatFit({ ...base, dueToday: 75 })).toBe(0);
    expect(newWordsThatFit({ ...base, dueToday: 400 })).toBe(0);
  });

  test("each coming day must still fit, with the new words' own reviews then", () => {
    // Tomorrow already has 70 answers; each new word adds 1 tomorrow: 5 fit.
    expect(newWordsThatFit({ ...base, upcoming: [70], laterAnswers: [1] })).toBe(5);
    // Day 3 is the tight one: 72 due, 0.5 each.
    expect(newWordsThatFit({ ...base, upcoming: [10, 20, 72], laterAnswers: [1, 0, 0.5] })).toBe(6);
  });

  test('none when a coming day is already over the time, even with room today', () => {
    expect(newWordsThatFit({ ...base, upcoming: [0, 90], laterAnswers: [1, 1] })).toBe(0);
  });

  test("a coming day the new words don't touch does not limit them", () => {
    const untouched = newWordsThatFit({ ...base, laterAnswers: [1, 0] });
    expect(untouched).toBeGreaterThan(0);
    expect(newWordsThatFit({ ...base, upcoming: [0, 500], laterAnswers: [1, 0] })).toBe(untouched);
  });

  test('never more than the steady share the time sustains (no bursts)', () => {
    // Each new word: 3 answers today and 5 over the next days: 75 / 8 = 9 a day at most.
    expect(newWordsThatFit({ ...base, laterAnswers: [2, 0, 1, 0, 0, 2] })).toBe(9);
  });

  test("a time too short for one word's share still allows one when today and the coming days fit", () => {
    expect(newWordsThatFit({ ...base, budget: 4, laterAnswers: [1, 1, 1] })).toBe(1);
    expect(newWordsThatFit({ ...base, budget: 4, dueToday: 2, laterAnswers: [1, 1, 1] })).toBe(0);
  });

  test("answers already given today leave less room today, but the coming days keep a whole day's time", () => {
    expect(newWordsThatFit({ ...base, answeredToday: 66 })).toBe(3); // 9 answers left
    expect(newWordsThatFit({ ...base, answeredToday: 66, upcoming: [72], laterAnswers: [1] })).toBe(
      3,
    );
  });

  test('never more than the words left', () => {
    expect(newWordsThatFit({ ...base, wordsLeft: 3 })).toBe(3);
    expect(newWordsThatFit({ ...base, wordsLeft: 0 })).toBe(0);
  });
});

describe('the time is kept and nothing is dropped', () => {
  test('no day needs more than the minutes, however large the goal and backlog', () => {
    for (const minutes of [10, 60]) {
      const forecast = forecastAdaptive(
        input({
          minutesPerDay: minutes,
          notStarted: 1104,
          started: [...learned(80, at(-3)), ...learned(51, at(2))],
          horizon: 365,
        }),
      );
      expect(Math.max(...forecast.days.map((d) => d.minutes))).toBeLessThanOrEqual(minutes);
    }
  });

  test('today counts the answers already given', () => {
    const forecast = forecastAdaptive(
      input({ notStarted: 100, answeredToday: BUDGET_10 - 9, horizon: 2 }),
    );
    expect(forecast.days[0].newWords).toBe(3); // 9 answers left, 3 a new word
  });

  test('a backlog larger than a day waits for the next days: every overdue review is answered', () => {
    const backlog = 200; // ~2.7 days of 10 min
    const forecast = forecastAdaptive(input({ started: learned(backlog, at(-5, 8)), horizon: 10 }));
    const waiting = forecast.days.map((d) => d.waiting);
    expect(waiting[0]).toBeGreaterThan(0);
    expect(waiting[0]).toBeLessThan(backlog);
    // It only goes down, to none.
    waiting.slice(1).forEach((w, i) => expect(w).toBeLessThanOrEqual(waiting[i]));
    expect(waiting.at(-1)).toBe(0);
  });
});

describe('reviews first, then new words as room allows', () => {
  test('no new word while reviews wait; new words start once caught up', () => {
    const forecast = forecastAdaptive(
      input({ started: learned(200, at(-5, 8)), notStarted: 50, horizon: 60 }),
    );
    for (const day of forecast.days) {
      if (day.waiting > 0) expect(day.newWords).toBe(0);
    }
    const firstNew = forecast.days.findIndex((d) => d.newWords > 0);
    expect(firstNew).toBeGreaterThan(0);
    // Reviews that waited come first that day; new words only after all of them.
    expect(forecast.days[firstNew - 1].waiting).toBeGreaterThan(0);
    expect(forecast.days[firstNew].waiting).toBe(0);
  });

  test('every word of the goal starts (none dropped) and the finish is the day the last one does', () => {
    const forecast = forecastAdaptive(input({ notStarted: 100 }));
    expect(sum(forecast.days.map((d) => d.newWords))).toBe(100);
    const last = forecast.days.findLastIndex((d) => d.newWords > 0);
    expect(forecast.allStartedOn).toBe(addDays(today, last));
  });

  test("new words never make a later day's reviews wait (their own reviews are counted)", () => {
    // Nothing started: any review that waits would be caused by the plan's own new words.
    for (const minutes of [5, 10, 30]) {
      const forecast = forecastAdaptive(
        input({ minutesPerDay: minutes, notStarted: 3000, horizon: 365 }),
      );
      expect(forecast.days.every((d) => d.waiting === 0)).toBe(true);
      expect(sum(forecast.days.map((d) => d.newWords))).toBeGreaterThan(0);
    }
  });

  test('more new words than "whatever is free today" would start would not fit later', () => {
    // Today alone would take 25 new words (75 answers, 3 each); their reviews and the ones
    // after must also fit, so the plan starts fewer on most days.
    const forecast = forecastAdaptive(input({ notStarted: 3000, horizon: 60 }));
    const counts = forecast.days.map((d) => d.newWords);
    expect(Math.max(...counts)).toBeLessThanOrEqual(25);
    expect(sum(counts) / counts.length).toBeLessThan(25);
  });

  test('fewer new words before and on a day when many reviews come due, more again after', () => {
    // 55 reviews due on day 5 (about 66 of 75 answers): the new words make room for them.
    const wave = forecastAdaptive(
      input({ started: learned(55, at(5)), notStarted: 3000, horizon: 30 }),
    );
    const calm = forecastAdaptive(input({ notStarted: 3000, horizon: 30 }));
    expect(wave.days[5].waiting).toBe(0); // every review of the wave fits its day
    expect(wave.days[5].newWords).toBeLessThan(calm.days[5].newWords);
    const before = sum(wave.days.slice(0, 5).map((d) => d.newWords));
    expect(before).toBeLessThan(sum(calm.days.slice(0, 5).map((d) => d.newWords)));
    // After the wave, new words start again.
    expect(sum(wave.days.slice(6, 12).map((d) => d.newWords))).toBeGreaterThan(0);
  });
});

describe('a finish only when one can be worked out', () => {
  test('reviews alone fill the time for the whole horizon: no finish, no new words, the plan goes on', () => {
    const forecast = forecastAdaptive(
      input({ minutesPerDay: 1, started: learned(400, at(-2, 8)), notStarted: 50, horizon: 30 }),
    );
    expect(forecast.allStartedOn).toBeNull();
    expect(forecast.days).toHaveLength(30);
    expect(sum(forecast.days.map((d) => d.newWords))).toBe(0);
    // Still catching up: fewer reviews wait at the end than at the start.
    expect(forecast.days.at(-1)!.waiting).toBeLessThan(forecast.days[0].waiting);
  });

  test('more words than fit in the horizon: no finish, but the words that fit start', () => {
    const forecast = forecastAdaptive(input({ notStarted: 100_000, horizon: 30 }));
    expect(forecast.allStartedOn).toBeNull();
    expect(sum(forecast.days.map((d) => d.newWords))).toBeGreaterThan(0);
  });

  test('a goal with every word started has nothing left to start: finished today', () => {
    expect(forecastAdaptive(input({ notStarted: 0 })).allStartedOn).toBe(today);
  });

  test('catching up first, then a finish once the words fit', () => {
    const forecast = forecastAdaptive(
      input({ started: learned(150, at(-3, 8)), notStarted: 60, horizon: 120 }),
    );
    expect(forecast.days[0].newWords).toBe(0);
    expect(forecast.allStartedOn).not.toBeNull();
  });
});

describe("which reviews go first (the order of today's list)", () => {
  const card = (due: Date, state = 2) => ({ due, state });
  const end = at(1, 0).getTime(); // tonight's midnight

  test('most overdue first; cards due later, or never studied, are not due today', () => {
    const groups = [
      { progress: card(at(-1)), order: 0, name: 'yesterday' },
      { progress: card(at(-9)), order: 1, name: 'nine days ago' },
      { progress: card(at(0, 20)), order: 2, name: 'tonight' },
      { progress: card(at(1, 9)), order: 3, name: 'tomorrow' },
      { progress: card(at(-20), 0), order: 4, name: 'new' },
    ];
    expect(dueInOrder(groups, end).map((g) => g.name)).toEqual([
      'nine days ago',
      'yesterday',
      'tonight',
    ]);
  });

  test('equally overdue: in the order the cards came in', () => {
    const due = at(-2);
    const groups = [
      { progress: card(due), order: 5 },
      { progress: card(due), order: 1 },
    ];
    expect(dueInOrder(groups, end).map((g) => g.order)).toEqual([1, 5]);
  });

  test('strictly in order: once a review waits, no later one goes ahead of it', () => {
    // 10 answers: 3 of the 4 more overdue (3 answers each) fit; the 4th waits, so the 5 less
    // overdue ones wait too, though 1 answer would fit one of them.
    expect(
      fitInOrder(
        [
          { count: 4, each: 3 },
          { count: 5, each: 1 },
        ],
        10,
      ),
    ).toEqual([3, 0]);
    expect(
      fitInOrder(
        [
          { count: 2, each: 3 },
          { count: 5, each: 1 },
        ],
        10,
      ),
    ).toEqual([2, 4]);
  });
});

test('the finish is the day the last word starts, not the day most have', () => {
  // 9 answers left today (3 new words); 12 words: 3 today, the other 9 tomorrow.
  const forecast = forecastAdaptive(
    input({ notStarted: 12, answeredToday: BUDGET_10 - 9, horizon: 5 }),
  );
  expect(forecast.days[0].newWords).toBe(3);
  expect(forecast.allStartedOn).toBe(addDays(today, 1));
});

test('new words come evenly, never stop-and-go: some every day, none over twice the usual day', () => {
  for (const minutes of [10, 60]) {
    const forecast = forecastAdaptive(input({ minutesPerDay: minutes, notStarted: 100_000 }));
    const counts = forecast.days.map((d) => d.newWords);
    const median = [...counts].sort((a, b) => a - b)[counts.length >> 1];
    expect(Math.min(...counts)).toBeGreaterThan(0);
    expect(Math.max(...counts)).toBeLessThanOrEqual(2 * median);
  }
});

test('a word still not started when the horizon ends: no finish', () => {
  // 3 of 12 words fit today's 9 answers left; the horizon is today only.
  const forecast = forecastAdaptive(
    input({ notStarted: 12, answeredToday: BUDGET_10 - 9, horizon: 1 }),
  );
  expect(forecast.days[0].newWords).toBe(3);
  expect(forecast.allStartedOn).toBeNull();
});

test('a due review costs one answer, a review a little more (it may be forgotten)', () => {
  expect(dueCardAnswers({ state: 1 }, 0.9)).toBe(1);
  expect(dueCardAnswers({ state: 2 }, 0.9)).toBeCloseTo(1.2);
});

test('a year for a large library is worked out quickly', () => {
  const start = Date.now();
  forecastAdaptive(
    input({
      minutesPerDay: 60,
      notStarted: 1104,
      started: [...learned(80, at(-3)), ...learned(51, at(2))],
      horizon: 365,
    }),
  );
  expect(Date.now() - start).toBeLessThan(1500);
});
