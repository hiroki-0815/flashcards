// The lean FSRS path (simulations only) must equal the installed ts-fsrs exactly (approved
// 2026-12-10): same algorithm, memory model, learning steps and fuzz. Compared field by field
// against `review` (the library) over long random answer sequences and arbitrary memory states,
// for every grade, fuzz on and off, and desired recall 0.7–0.97. A library update must be
// checked again before the lean path is trusted: the version test fails until it is.
import { FSRSVersion, get_fuzz_range } from 'ts-fsrs';

import {
  fuzzRange,
  LEAN_FSRS_VERIFIED_VERSION,
  leanDaysUntilRecallBelow,
  leanRecallAt,
  leanReview,
} from './fsrsLean';
import {
  daysUntilRecallBelow,
  GRADES,
  predictRecall,
  recallAt,
  review,
  type Progress,
  type ReviewGrade,
} from './scheduler';

const DAY = 86_400_000;
const T0 = new Date(Date.UTC(2026, 11, 9, 8, 0));
const RETENTIONS = [0.7, 0.8, 0.85, 0.9, 0.95, 0.97];

/** A small seeded generator (the test's own; independent of the code under test). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const fresh = (at: Date): Progress => ({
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

function pickGrade(random: () => number): ReviewGrade {
  const x = random();
  return x < 0.2 ? 'again' : x < 0.3 ? 'hard' : x < 0.9 ? 'good' : 'easy';
}

/** When the next answer comes: on time, early, late, much later, or the clock went back. */
function nextTime(p: Progress, at: Date, random: () => number): Date {
  const x = random();
  const due = p.due.getTime();
  if (x < 0.5) return new Date(Math.max(at.getTime(), due) + random() * 6 * 3600_000);
  if (x < 0.65) return new Date(at.getTime() + random() * 3 * DAY); // early
  if (x < 0.85) return new Date(due + random() * 60 * DAY); // overdue
  if (x < 0.97) return new Date(due + random() * 400 * DAY); // long gap
  return new Date(at.getTime() - random() * 2 * DAY); // clock went backwards
}

const same = (lean: Progress, library: Progress) => {
  expect({ ...lean, due: lean.due.getTime(), lastReview: lean.lastReview?.getTime() }).toEqual({
    ...library,
    due: library.due.getTime(),
    lastReview: library.lastReview?.getTime(),
  });
};

describe.each(RETENTIONS)('desired recall %p', (retention) => {
  test.each([true, false])('random answer sequences equal the library (fuzz %p)', (fuzz) => {
    const random = rng(Math.round(retention * 1000) + (fuzz ? 1 : 0));
    const states = new Set<number>();
    for (let card = 0; card < 60; card++) {
      let at = new Date(T0.getTime() + random() * 30 * DAY);
      let p = fresh(at);
      for (let k = 0; k < 40; k++) {
        const grade = pickGrade(random);
        states.add(p.state);
        const library = review(p, grade, at, retention, { fuzz }).progress;
        same(leanReview(p, grade, at, retention, fuzz), library);
        p = library;
        at = nextTime(p, at, random);
      }
    }
    // Every stage was exercised: new, learning, review and relearning.
    expect([...states].sort()).toEqual([0, 1, 2, 3]);
  });
});

test('arbitrary memory states, every stage and grade, equal the library', () => {
  const random = rng(42);
  for (let k = 0; k < 4000; k++) {
    const state = 1 + Math.floor(random() * 3);
    const last = new Date(T0.getTime() - random() * 500 * DAY);
    const p: Progress = {
      due: new Date(last.getTime() + random() * 200 * DAY),
      stability: random() < 0.1 ? 0.001 + random() * 0.1 : Math.exp(random() * 9 - 2),
      difficulty: 1 + random() * 9,
      scheduledDays: Math.floor(random() * 300),
      // Out-of-range steps too (graduates at once).
      learningSteps: Math.floor(random() * 4),
      reps: Math.floor(random() * 50),
      lapses: Math.floor(random() * 10),
      state,
      lastReview: last,
    };
    const at = new Date(
      last.getTime() + (random() < 0.2 ? random() * 3600_000 : random() * 400 * DAY),
    );
    const retention = RETENTIONS[Math.floor(random() * RETENTIONS.length)];
    const fuzz = random() < 0.8;
    for (const grade of GRADES) {
      same(
        leanReview(p, grade, at, retention, fuzz),
        review(p, grade, at, retention, { fuzz }).progress,
      );
    }
  }
});

test('fuzz: the same answer always gets the same date, and dates spread like the library', () => {
  // A word in review, answered at many moments: the lean dates equal the library's one by one,
  // so the spread is the library's too (not merely similar).
  const base: Progress = {
    ...fresh(T0),
    state: 2,
    stability: 40,
    difficulty: 5,
    reps: 6,
    lastReview: new Date(T0.getTime() - 40 * DAY),
    due: T0,
  };
  const days = new Set<number>();
  for (let m = 0; m < 500; m++) {
    const at = new Date(T0.getTime() + m * 61_000);
    const lean = leanReview(base, 'good', at, 0.9, true);
    same(lean, review(base, 'good', at, 0.9).progress);
    days.add(lean.scheduledDays);
  }
  expect(days.size).toBeGreaterThan(3); // fuzz is on: intervals vary
});

test('recall equals the library at any time after the last answer', () => {
  const random = rng(7);
  for (let k = 0; k < 3000; k++) {
    const last = new Date(T0.getTime() - random() * 900 * DAY);
    const p: Progress = {
      ...fresh(last),
      state: 1 + Math.floor(random() * 3),
      stability: Math.exp(random() * 10 - 3),
      difficulty: 1 + random() * 9,
      lastReview: last,
    };
    const at = new Date(last.getTime() + (random() - 0.05) * 1000 * DAY);
    expect(leanRecallAt(p, at)).toBe(recallAt(p, at));
    expect(leanRecallAt(p, at)).toBe(predictRecall(p, at));
  }
  expect(leanRecallAt(fresh(T0), T0)).toBe(0);
});

test('fuzz ranges equal the library for every interval and elapsed time', () => {
  for (const maximum of [36500, 365, 30]) {
    for (let ivl = 1; ivl <= 3000; ivl++) {
      for (const elapsed of [0, 1, 2, Math.floor(ivl / 2), ivl - 1, ivl, ivl + 5, 4000]) {
        const lib = get_fuzz_range(ivl, elapsed, maximum);
        expect(fuzzRange(ivl, elapsed, maximum)).toEqual({ min: lib.min_ivl, max: lib.max_ivl });
      }
    }
  }
});

test('days until recall falls below a line equal the library', () => {
  const random = rng(11);
  for (let k = 0; k < 3000; k++) {
    const stability = Math.exp(random() * 10 - 3);
    for (const threshold of [0.5, 0.8, 0.85, 0.9, 0.95]) {
      expect(leanDaysUntilRecallBelow(stability, threshold)).toBe(
        daysUntilRecallBelow(stability, threshold),
      );
    }
  }
});

test('the lean path was verified against the installed library version', () => {
  // A ts-fsrs update fails here: rerun this file's comparisons and read the library's changes
  // (new parameters, steps or fuzz) before updating the verified version.
  expect(FSRSVersion).toBe(LEAN_FSRS_VERIFIED_VERSION);
});
