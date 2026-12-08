// Reusing forecasts (M2): an unchanged input reuses its result; any change the simulation
// reads simulates again; a cancelled simulation keeps nothing; only the latest request counts.
import { review, type Progress } from '@/features/study/scheduler';

import { createForecastCache, forecastKey, latestOnly } from './forecastCache';
import {
  ForecastCancelled,
  type MemorizationForecast,
  type MemorizationInput,
} from './memorization';

const NOW = new Date(2026, 11, 7, 8, 0);
const fresh: Progress = {
  due: NOW,
  stability: 0,
  difficulty: 0,
  scheduledDays: 0,
  learningSteps: 0,
  reps: 0,
  lapses: 0,
  state: 0,
  lastReview: null,
};
const studied = (grades: ('good' | 'again')[]) =>
  grades.reduce(
    (p, g, i) => review(p, g, new Date(NOW.getTime() - (30 - i * 5) * 86_400_000)).progress,
    fresh,
  );

const input = (over: Partial<MemorizationInput> = {}): MemorizationInput => ({
  now: NOW,
  goalStarted: [studied(['good', 'good']), studied(['good', 'again', 'good'])],
  goalNotStarted: 10,
  otherAnswers: [3, 2, 1],
  otherOverdue: 0,
  answeredToday: 0,
  minutesPerDay: 15,
  pace: { secondsPerAnswer: 8, answersPerNewCard: 3 },
  retention: 0.9,
  newWords: { kind: 'ownPace' },
  horizon: 365,
  ...over,
});

/** A stand-in simulation that counts its calls and returns a distinct result each time. */
function counting() {
  let calls = 0;
  const run = async (): Promise<MemorizationForecast> => ({
    today: '2026-12-07',
    horizon: ++calls,
    totalWords: 0,
    sampled: false,
    runs: [],
  });
  return { run, calls: () => calls };
}

test('the same input is simulated once', async () => {
  const sim = counting();
  const cache = createForecastCache(sim.run);
  const first = await cache.forecast(input());
  // A new but equal input (as a screen would build again).
  const again = await cache.forecast(input());
  expect(again).toBe(first);
  expect(sim.calls()).toBe(1);
  expect(cache.simulations()).toBe(1);
});

test('later the same day, with nothing changed, the result is reused', async () => {
  const sim = counting();
  const cache = createForecastCache(sim.run);
  await cache.forecast(input());
  await cache.forecast(input({ now: new Date(2026, 11, 7, 21, 30) }));
  expect(sim.calls()).toBe(1);
});

test('any change the simulation reads makes a new forecast', () => {
  const key = forecastKey(input());
  const changed: Partial<MemorizationInput>[] = [
    { now: new Date(2026, 11, 8, 8, 0) }, // the next day
    { minutesPerDay: 20 },
    { minutesPerDay: null },
    { goalNotStarted: 11 },
    { answeredToday: 1 }, // studied today
    { otherOverdue: 1 },
    { otherAnswers: [3, 2, 2] },
    { retention: 0.85 },
    { pace: { secondsPerAnswer: 7, answersPerNewCard: 3 } },
    { newWords: { kind: 'by', lastNewDay: '2026-12-20' } },
    { horizon: 200 },
    { recallOdds: 0.8 },
    { runs: 64 },
    { maxWords: 80 },
    { seed: 2 },
  ];
  for (const over of changed) expect(forecastKey(input(over))).not.toBe(key);
  // One card answered again (its progress changed), or one more started card.
  const [a, b] = input().goalStarted;
  expect(forecastKey(input({ goalStarted: [a, review(b, 'good', NOW).progress] }))).not.toBe(key);
  expect(forecastKey(input({ goalStarted: [a, b, a] }))).not.toBe(key);
  // Each field of a card's progress counts.
  for (const field of [
    'stability',
    'difficulty',
    'scheduledDays',
    'learningSteps',
    'reps',
    'lapses',
    'state',
  ] as const) {
    expect(forecastKey(input({ goalStarted: [a, { ...b, [field]: b[field] + 1 }] }))).not.toBe(key);
  }
  expect(
    forecastKey(input({ goalStarted: [a, { ...b, due: new Date(b.due.getTime() + 1) }] })),
  ).not.toBe(key);
  expect(forecastKey(input({ goalStarted: [a, { ...b, lastReview: null }] }))).not.toBe(key);
});

test('a cancelled simulation keeps nothing: asking again simulates', async () => {
  let calls = 0;
  const cache = createForecastCache(async (_input, signal) => {
    calls++;
    if (signal?.aborted) throw new ForecastCancelled();
    return { today: '2026-12-07', horizon: 1, totalWords: 0, sampled: false, runs: [] };
  });
  const controller = new AbortController();
  controller.abort();
  await expect(cache.forecast(input(), controller.signal)).rejects.toBeInstanceOf(
    ForecastCancelled,
  );
  await cache.forecast(input());
  expect(calls).toBe(2);
});

test('only the most recent results are kept', async () => {
  const sim = counting();
  const cache = createForecastCache(sim.run);
  for (let m = 1; m <= 40; m++) await cache.forecast(input({ minutesPerDay: m }));
  await cache.forecast(input({ minutesPerDay: 40 })); // recent: kept
  expect(sim.calls()).toBe(40);
  await cache.forecast(input({ minutesPerDay: 1 })); // oldest: dropped
  expect(sim.calls()).toBe(41);
});

test('a result just reused is kept over older ones', async () => {
  const sim = counting();
  const cache = createForecastCache(sim.run);
  for (let m = 1; m <= 32; m++) await cache.forecast(input({ minutesPerDay: m }));
  await cache.forecast(input({ minutesPerDay: 1 })); // the oldest, used again
  await cache.forecast(input({ minutesPerDay: 33 })); // one too many: 2 goes, not 1
  expect(sim.calls()).toBe(33);
  await cache.forecast(input({ minutesPerDay: 1 }));
  expect(sim.calls()).toBe(33);
  await cache.forecast(input({ minutesPerDay: 2 }));
  expect(sim.calls()).toBe(34);
});

test('starting a new request cancels the one before', () => {
  const latest = latestOnly();
  const first = latest.next();
  expect(first.aborted).toBe(false);
  const second = latest.next();
  expect(first.aborted).toBe(true);
  expect(second.aborted).toBe(false);
  latest.cancel();
  expect(second.aborted).toBe(true);
});
