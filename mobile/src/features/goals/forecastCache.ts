// Reusing memorization forecasts (M2). A forecast depends only on its input, so an unchanged
// input (same cards and their progress, same day, settings and library load) reuses the result
// instead of simulating again: opening a screen twice, or a deadline check simulating the same
// plan twice, costs one simulation. Results stay in memory (a few, most recent kept); nothing
// is saved. Pure apart from that memory.
import type { Progress } from '@/features/study/scheduler';

import { toDayKey } from './goalPlan';
import {
  forecastMemorizationAsync,
  type MemorizationForecast,
  type MemorizationInput,
} from './memorization';

/** How many results are kept (the newest). A deadline check uses about ten. */
const KEPT = 32;

/** A 32-bit FNV-1a hash of numbers (their exact values), as text. */
function hashNumbers(values: Iterable<number>): string {
  let h = 0x811c9dc5;
  const view = new DataView(new ArrayBuffer(8));
  for (const v of values) {
    view.setFloat64(0, v);
    for (let i = 0; i < 8; i++) {
      h ^= view.getUint8(i);
      h = Math.imul(h, 0x01000193);
    }
  }
  return (h >>> 0).toString(36);
}

function* progressNumbers(list: readonly Progress[]) {
  for (const p of list) {
    yield p.due.getTime();
    yield p.stability;
    yield p.difficulty;
    yield p.scheduledDays;
    yield p.learningSteps;
    yield p.reps;
    yield p.lapses;
    yield p.state;
    yield p.lastReview?.getTime() ?? -1;
  }
}

/** Cards' progress as a short key (every field the scheduler reads). */
export function progressKey(list: readonly Progress[]): string {
  return `${list.length}:${hashNumbers(progressNumbers(list))}`;
}

/**
 * The input's identity: everything the simulation reads. `now` counts by its day only: within
 * a day, the same cards in the same states give the same plan (answering changes the states
 * and `answeredToday`, so studying makes a new key).
 */
export function forecastKey(input: MemorizationInput): string {
  const { goalStarted: _started, otherAnswers, now, ...rest } = input;
  return JSON.stringify({
    ...rest,
    day: toDayKey(now),
    started: progressKey(input.goalStarted),
    others: `${otherAnswers.length}:${hashNumbers(otherAnswers)}`,
  });
}

export type ForecastCache = {
  /** The forecast for `input`: reused when an equal input was simulated, else simulated. */
  forecast: (input: MemorizationInput, signal?: AbortSignal) => Promise<MemorizationForecast>;
  /** How many simulations actually ran (for tests and the timing screen). */
  simulations: () => number;
};

export function createForecastCache(
  run: (input: MemorizationInput, signal?: AbortSignal) => Promise<MemorizationForecast> = (
    input,
    signal,
  ) => forecastMemorizationAsync(input, undefined, undefined, signal),
): ForecastCache {
  const results = new Map<string, MemorizationForecast>();
  let count = 0;
  return {
    forecast: async (input, signal) => {
      const key = forecastKey(input);
      const kept = results.get(key);
      if (kept) {
        // Most recently used last.
        results.delete(key);
        results.set(key, kept);
        return kept;
      }
      count++;
      // A cancelled simulation throws here and keeps nothing.
      const forecast = await run(input, signal);
      results.set(key, forecast);
      if (results.size > KEPT) results.delete(results.keys().next().value!);
      return forecast;
    },
    simulations: () => count,
  };
}

/**
 * Only the latest request counts: starting one cancels the one before (the learner changed the
 * minutes or the day before the old answer came). Each call gets its own signal.
 */
export function latestOnly() {
  let current: AbortController | null = null;
  return {
    next: (): AbortSignal => {
      current?.abort();
      current = new AbortController();
      return current.signal;
    },
    cancel: () => {
      current?.abort();
      current = null;
    },
  };
}
