// All-word goals (P4b, approved 2026-12-09). Expectations come from the definition: a goal is
// complete when every selected word has met the memorization criteria at least once AND at
// least 95% of them meet them that day; words memorized before today count as memorized once;
// a milestone touched briefly at a peak is not the day it holds; a larger deck never completes
// sooner than a smaller one under the same conditions.
import { isMemoryEstablished } from '@/features/study/memory';
import type { Progress } from '@/features/study/scheduler';

import { dayAt, deckForecast, heldFrom, HELD_DAYS } from './deckForecast';
import {
  COMPLETION_HELD,
  ForecastSession,
  forecastMemorization,
  type MemorizationInput,
} from './memorization';

const NOW = new Date(2026, 11, 9, 8, 0);
const DAY = 86_400_000;

const input = (over: Partial<MemorizationInput> = {}): MemorizationInput => ({
  now: NOW,
  goalStarted: [],
  goalNotStarted: 0,
  otherAnswers: [],
  otherOverdue: 0,
  answeredToday: 0,
  minutesPerDay: null,
  pace: { secondsPerAnswer: 8, answersPerNewCard: 3 },
  retention: 0.9,
  newWords: { kind: 'ownPace' },
  horizon: 365,
  runs: 16,
  seed: 3,
  ...over,
});

/** A word in long-term review, answered `daysAgo` days ago with this stability. */
const reviewWord = (stability: number, daysAgo: number): Progress => {
  const last = new Date(NOW.getTime() - daysAgo * DAY);
  return {
    due: new Date(last.getTime() + Math.round(stability) * DAY),
    stability,
    difficulty: 5,
    scheduledDays: Math.round(stability),
    learningSteps: 0,
    reps: 5,
    lapses: 0,
    state: 2,
    lastReview: last,
  };
};

describe('a run: both completion conditions on the same day', () => {
  test('complete only once every word has been memorized at least once', () => {
    const f = forecastMemorization(input({ goalNotStarted: 30 }));
    for (const run of f.runs) {
      expect(run.allMemorizedOnce).not.toBeNull();
      expect(run.completed).not.toBeNull();
      expect(run.completed!).toBeGreaterThanOrEqual(run.allMemorizedOnce!);
      // The latest word's first memorized day is when "every word once" is met.
      expect(run.allMemorizedOnce).toBe(Math.max(...run.words.map((w) => w.first!)));
    }
  });

  test('complete only on a day with at least 95% memorized', () => {
    const f = forecastMemorization(input({ goalNotStarted: 30 }));
    for (const run of f.runs) {
      expect(run.coverage[run.completed!]).toBeGreaterThanOrEqual(COMPLETION_HELD - 1e-6);
      // No earlier day after "every word once" qualified.
      for (let d = Math.max(0, run.allMemorizedOnce!); d < run.completed!; d++) {
        expect(run.coverage[d]).toBeLessThan(COMPLETION_HELD);
      }
    }
  });

  test("a word's first memorized day is the first day it counts as memorized", () => {
    const f = forecastMemorization(input({ goalNotStarted: 1, horizon: 400 }));
    for (const run of f.runs) {
      const first = run.words[0].first!;
      expect(run.coverage[first]).toBe(1);
      for (let d = 0; d < first; d++) expect(run.coverage[d]).toBe(0);
    }
  });

  test('a word that never meets the criteria in the horizon: never complete', () => {
    // One word is never started (no time for new words at all): nothing completes.
    const f = forecastMemorization(input({ goalNotStarted: 5, minutesPerDay: 0, horizon: 60 }));
    for (const run of f.runs) {
      expect(run.allMemorizedOnce).toBeNull();
      expect(run.completed).toBeNull();
    }
  });

  test('words memorized before today count as memorized once', () => {
    // Strong words, all memorized now and before: "every word once" is met before today.
    const strong = Array.from({ length: 10 }, (_, k) => reviewWord(60 + k, 2));
    expect(strong.every((p) => isMemoryEstablished(p, NOW))).toBe(true);
    const f = forecastMemorization(
      input({ goalStarted: strong, goalStartedMemorizedOnce: strong.map(() => true) }),
    );
    for (const run of f.runs) {
      expect(run.allMemorizedOnce).toBe(-1);
      expect(run.completed).toBe(0);
    }
  });

  test('a studied word not yet memorized is not counted before it is', () => {
    const weak = [reviewWord(3, 1), reviewWord(60, 2)];
    const f = forecastMemorization(
      input({ goalStarted: weak, goalStartedMemorizedOnce: [false, true] }),
    );
    for (const run of f.runs) {
      expect(run.words[0].first === null || run.words[0].first >= 0).toBe(true);
      expect(run.words[1].first).toBe(-1);
    }
  });
});

describe('milestones that hold, not a brief touch', () => {
  test('a share touched for a day at a peak is not held until it stays', () => {
    const path = [0.8, 0.96, 0.9, 0.85, ...new Array(30).fill(0.97)];
    expect(heldFrom(path, 0.95)).toBe(4);
  });

  test(`held means ${HELD_DAYS} days in a row`, () => {
    const short = [...new Array(HELD_DAYS - 1).fill(0.96), 0.9, ...new Array(HELD_DAYS).fill(0.96)];
    expect(heldFrom(short, 0.95)).toBe(HELD_DAYS);
    expect(heldFrom(new Array(HELD_DAYS - 1).fill(1), 0.95)).toBeNull();
  });
});

describe('the deck model', () => {
  test('a larger deck under the same conditions never completes sooner', () => {
    const at = (words: number) =>
      deckForecast(
        forecastMemorization(
          input({ goalNotStarted: words, minutesPerDay: 30, horizon: 400, runs: 16 }),
        ),
      );
    const small = at(300);
    const large = at(1210);
    for (const share of [0.5, 0.8]) {
      const s = dayAt(small.completed, share);
      const l = dayAt(large.completed, share);
      expect(s).not.toBeNull();
      if (l !== null) expect(l).toBeGreaterThanOrEqual(s!);
    }
  });

  test('chances of completion never go down over the days', () => {
    const deck = deckForecast(
      forecastMemorization(input({ goalNotStarted: 400, minutesPerDay: 20, horizon: 400 })),
    );
    for (let d = 1; d < deck.completed.length; d++) {
      expect(deck.completed[d]).toBeGreaterThanOrEqual(deck.completed[d - 1] - 1e-12);
      expect(deck.allOnce[d]).toBeGreaterThanOrEqual(deck.allOnce[d - 1] - 1e-12);
    }
  });

  test('completion is never before every word could have been memorized once', () => {
    const deck = deckForecast(
      forecastMemorization(input({ goalNotStarted: 400, minutesPerDay: 20, horizon: 400 })),
    );
    for (let d = 0; d < deck.completed.length; d++) {
      expect(deck.completed[d]).toBeLessThanOrEqual(deck.allOnce[d] + 1e-12);
    }
  });
});

/** Runs a session's steps to the end. */
const drain = (steps: Generator<void, void, void>) => {
  while (!steps.next().done);
};

describe('a growing forecast equals one simulated at once (what adaptive planning relies on)', () => {
  const base = () =>
    input({
      goalStarted: [reviewWord(3, 1), reviewWord(30, 10), reviewWord(80, 5)],
      goalStartedMemorizedOnce: [false, true, true],
      goalNotStarted: 200,
      minutesPerDay: 15,
      otherAnswers: new Array(400).fill(20),
      horizon: 300,
      runs: 12,
    });

  test('runs added later equal the same runs simulated together', () => {
    const session = new ForecastSession(base());
    drain(session.grow(5, 300));
    drain(session.grow(12, 300));
    expect(session.forecast().runs).toEqual(forecastMemorization(base()).runs);
  });

  test('days continued later equal days simulated at once', () => {
    const session = new ForecastSession(base());
    drain(session.grow(12, 90));
    drain(session.grow(12, 200));
    drain(session.grow(12, 300));
    expect(session.forecast().runs).toEqual(forecastMemorization(base()).runs);
  });

  test('a run stopped at a day equals a forecast whose horizon is that day', () => {
    const session = new ForecastSession(base());
    drain(session.grow(12, 120));
    const short = forecastMemorization({ ...base(), horizon: 120 });
    expect(session.forecast()).toEqual(short);
  });
});
