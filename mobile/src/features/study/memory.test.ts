// "Memory established" (記憶の定着): the three criteria and their boundaries. The recall
// expectations come from FSRS-6's published forgetting curve, R(t) = (1 + F·t/S)^(−d) with
// F = 0.9^(−1/d) − 1 (so R = 90% when t = S), using the scheduler's default decay d.
import { default_w } from 'ts-fsrs';

import { isMemoryEstablished, MEMORY_ESTABLISHED, recallChance } from './memory';

const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date(2026, 11, 6, 9, 0);
const daysAfter = (days: number, from = T0) => new Date(from.getTime() + days * DAY);
const longTerm = (stability: number, lastReview: Date | null = T0) => ({
  state: 2,
  stability,
  lastReview,
});

const decay = default_w[20];
const factor = 0.9 ** (-1 / decay) - 1;
const curve = (days: number, stability: number) => (1 + (factor * days) / stability) ** -decay;
/** Whole days after the answer while recall is still at least `recall` (FSRS counts whole days). */
const lastDayAtLeast = (recall: number, stability: number) =>
  Math.floor((stability * (recall ** (-1 / decay) - 1)) / factor);

test('the criteria are the documented product values', () => {
  expect(MEMORY_ESTABLISHED).toEqual({
    LONG_TERM_STATE: 2,
    MIN_STABILITY_DAYS: 21,
    MIN_RECALL: 0.85,
  });
});

test("recall follows FSRS's forgetting curve: 100% right after, 90% when days = stability", () => {
  expect(recallChance(longTerm(21), T0)).toBeCloseTo(1, 6);
  expect(recallChance(longTerm(21), daysAfter(21))).toBeCloseTo(0.9, 6);
  for (const [days, stability] of [
    [5, 21],
    [40, 21],
    [100, 30],
    [3, 2.5],
  ]) {
    expect(recallChance(longTerm(stability), daysAfter(days))).toBeCloseTo(
      curve(days, stability),
      6,
    );
  }
});

test('stability: 21 days counts, just under does not', () => {
  expect(isMemoryEstablished(longTerm(21), T0)).toBe(true);
  expect(isMemoryEstablished(longTerm(20.999), T0)).toBe(false);
  expect(isMemoryEstablished(longTerm(400), T0)).toBe(true);
});

test('only the long-term stage counts: new, learning and relearning (forgotten) words do not', () => {
  for (const state of [0, 1, 3]) {
    expect(isMemoryEstablished({ state, stability: 50, lastReview: T0 }, T0)).toBe(false);
  }
});

test('a word never answered does not count', () => {
  expect(isMemoryEstablished(longTerm(50, null), T0)).toBe(false);
});

test('overdue: it counts while recall is at least 85%, not from the day it drops below', () => {
  const last = lastDayAtLeast(0.85, 21);
  expect(last).toBeGreaterThan(21); // a word due today still counts
  expect(isMemoryEstablished(longTerm(21), daysAfter(last))).toBe(true);
  expect(isMemoryEstablished(longTerm(21), daysAfter(last + 1))).toBe(false);
  // A stronger memory stays above 85% for longer.
  const strong = lastDayAtLeast(0.85, 60);
  expect(isMemoryEstablished(longTerm(60), daysAfter(strong))).toBe(true);
  expect(isMemoryEstablished(longTerm(60), daysAfter(strong + 1))).toBe(false);
});

test('time is counted from the answer in whole days: the hour of the day and time zone do not matter', () => {
  const last = lastDayAtLeast(0.85, 21);
  const lateAnswer = new Date(2026, 11, 6, 23, 30);
  const almost = new Date(lateAnswer.getTime() + (last + 1) * DAY - 60_000);
  expect(isMemoryEstablished(longTerm(21, lateAnswer), almost)).toBe(true);
  expect(isMemoryEstablished(longTerm(21, lateAnswer), new Date(almost.getTime() + 60_000))).toBe(
    false,
  );
});

test('a clock set back (an answer "in the future") does not fail: recall counts as just answered', () => {
  expect(recallChance(longTerm(21, daysAfter(2)), T0)).toBeCloseTo(1, 6);
  expect(isMemoryEstablished(longTerm(21, daysAfter(2)), T0)).toBe(true);
});
