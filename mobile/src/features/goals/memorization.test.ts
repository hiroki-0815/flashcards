// Memorization forecast (M1). Expectations come from the definitions in docs/development-plan.md
// (M1): the app's own "memory established", FSRS's own scheduling, daily time shared with the
// library, no date when a target isn't reached, a range rather than one day.
import { isMemoryEstablished } from '@/features/study/memory';
import { review, type Progress } from '@/features/study/scheduler';

import { addDays, daysBetween, fromDayKey, toDayKey } from './goalPlan';
import {
  chanceHeldOn,
  chanceReachedBy,
  coverageOn,
  dailyMinutes,
  firstLearningRange,
  forecastMemorization,
  forecastMemorizationAsync,
  ForecastCancelled,
  maintenanceMinutes,
  memorizationRuns,
  reachedRange,
  calibrate,
  recallCalibration,
  type MemorizationInput,
  type PastReview,
} from './memorization';
import { recallAt } from '@/features/study/scheduler';

const NOW = new Date(2026, 11, 7, 8, 0); // Monday 08:00, local time
const TODAY = toDayKey(NOW);
const PACE = { secondsPerAnswer: 8, answersPerNewCard: 3 };

const input = (over: Partial<MemorizationInput> = {}): MemorizationInput => ({
  now: NOW,
  goalStarted: [],
  goalNotStarted: 0,
  otherAnswers: [],
  otherOverdue: 0,
  answeredToday: 0,
  minutesPerDay: null,
  pace: PACE,
  retention: 0.9,
  newWords: { kind: 'ownPace' },
  horizon: 365,
  runs: 16,
  seed: 3,
  ...over,
});

/** A word in long-term review: last answered `daysAgo` days ago with this stability. */
const reviewWord = (stability: number, daysAgo: number, difficulty = 5): Progress => {
  const last = new Date(NOW.getTime() - daysAgo * 86_400_000);
  return {
    due: new Date(last.getTime() + Math.round(stability) * 86_400_000),
    stability,
    difficulty,
    scheduledDays: Math.round(stability),
    learningSteps: 0,
    reps: 5,
    lapses: 0,
    state: 2,
    lastReview: last,
  };
};

/** Practically never forgets: FSRS's odds of recall multiplied by a billion. */
const PERFECT = 1e9;

describe("the memorized criteria are the app's", () => {
  test('a word already memorized counts from today', () => {
    const forecast = forecastMemorization(input({ goalStarted: [reviewWord(40, 1)] }));
    expect(isMemoryEstablished(reviewWord(40, 1), NOW)).toBe(true); // the premise
    expect(reachedRange(forecast, 1)).toEqual({ likely: TODAY, late: TODAY });
  });

  test('a long-overdue word with high stability does not count until reviewed', () => {
    // Stability 30, last answered 80 days ago: recall now is far below 85%.
    const overdue = reviewWord(30, 80);
    expect(isMemoryEstablished(overdue, NOW)).toBe(false);
    const forecast = forecastMemorization(input({ goalStarted: [overdue], recallOdds: PERFECT }));
    expect(coverageOn(forecast, TODAY)).toBe(1); // reviewed today (no time limit), then memorized
    const noTime = forecastMemorization(
      input({ goalStarted: [overdue], minutesPerDay: 1, otherOverdue: 10_000 }),
    );
    expect(coverageOn(noTime, TODAY)).toBe(0); // no room to review it: not memorized
  });

  test('with no forgetting, a new word is memorized on the day a direct FSRS step-through says', () => {
    // The definition, step by step: studied today until it leaves the day's steps, then
    // answered "Good" when due (at midday on later days); the first day it is established.
    let progress: Progress = {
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
    const endOf = (i: number) => fromDayKey(addDays(TODAY, i + 1))!;
    let expected: number | null = null;
    for (let i = 0; i < 365 && expected === null; i++) {
      const midday = fromDayKey(addDays(TODAY, i))!;
      midday.setHours(12);
      const at = i === 0 ? NOW : midday;
      while (progress.due < endOf(i)) {
        progress = review(progress, 'good', progress.due > at ? progress.due : at).progress;
      }
      if (isMemoryEstablished(progress, endOf(i))) expected = i;
    }
    const forecast = forecastMemorization(input({ goalNotStarted: 1, recallOdds: PERFECT }));
    expect(expected).not.toBeNull();
    expect(reachedRange(forecast, 1)).toEqual({
      likely: addDays(TODAY, expected!),
      late: addDays(TODAY, expected!),
    });
  });
});

describe('forgetting, time and workload', () => {
  test('forgetting makes memorizing take longer than never forgetting', () => {
    const words = { goalNotStarted: 60, minutesPerDay: 20 };
    const perfect = reachedRange(
      forecastMemorization(input({ ...words, recallOdds: PERFECT })),
      0.9,
    )!;
    const real = reachedRange(forecastMemorization(input(words)), 0.9)!;
    expect(daysBetween(perfect.likely, real.likely)).toBeGreaterThan(0);
  });

  test('more daily time never makes the date later (no forgetting: exact)', () => {
    const at = (minutes: number) =>
      reachedRange(
        forecastMemorization(
          input({ goalNotStarted: 200, minutesPerDay: minutes, recallOdds: PERFECT, runs: 1 }),
        ),
        0.9,
      )!.likely;
    const days = [5, 10, 20, 40].map(at);
    for (let k = 1; k < days.length; k++) expect(days[k] <= days[k - 1]).toBe(true);
    expect(days[3] < days[0]).toBe(true);
  });

  test('more daily time helps until memory needs elapsed days: then it stops helping', () => {
    const likely = (minutes: number | null) =>
      reachedRange(
        forecastMemorization(input({ goalNotStarted: 30, minutesPerDay: minutes })),
        0.9,
      )!.likely;
    // 30 words fit easily in 30 minutes: an hour, or no limit, finishes no sooner.
    expect(likely(60)).toBe(likely(30));
    expect(likely(null)).toBe(likely(30));
  });

  test("the rest of the library's reviews take time: a big backlog makes the date later", () => {
    const base = { goalNotStarted: 100, minutesPerDay: 15 };
    const free = reachedRange(forecastMemorization(input(base)), 0.9)!;
    const busy = reachedRange(
      forecastMemorization(input({ ...base, otherAnswers: new Array(365).fill(60) })),
      0.9,
    )!;
    expect(daysBetween(free.likely, busy.likely)).toBeGreaterThan(0);
  });

  test('the daily time is kept: on average within it, and no day far over it', () => {
    const forecast = forecastMemorization(input({ goalNotStarted: 300, minutesPerDay: 15 }));
    const minutes = dailyMinutes(forecast).slice(0, 120);
    // Reviews are fitted by their expected answers; a day with more forgetting runs a little over.
    expect(Math.max(...minutes)).toBeLessThanOrEqual(15 * 1.25);
    expect(minutes.reduce((s, m) => s + m, 0) / minutes.length).toBeLessThanOrEqual(15);
  });

  test('a learner who recalls less than FSRS predicts memorizes later', () => {
    const base = { goalNotStarted: 60, minutesPerDay: 20 };
    const typical = reachedRange(forecastMemorization(input(base)), 0.9)!;
    const weaker = reachedRange(forecastMemorization(input({ ...base, recallOdds: 0.5 })), 0.9)!;
    expect(daysBetween(typical.likely, weaker.likely)).toBeGreaterThan(0);
  });

  test('words already well learned are memorized sooner than new ones', () => {
    const learned = Array.from({ length: 40 }, () => reviewWord(12, 2));
    const fromHistory = reachedRange(forecastMemorization(input({ goalStarted: learned })), 0.9)!;
    const fromScratch = reachedRange(forecastMemorization(input({ goalNotStarted: 40 })), 0.9)!;
    expect(fromHistory.likely < fromScratch.likely).toBe(true);
  });
});

describe('memorized words can be forgotten again', () => {
  test('a memorized word that is never reviewed drops out when recall falls below the line', () => {
    // No time for it: the library's backlog fills every day.
    const word = reviewWord(25, 0);
    const forecast = forecastMemorization(
      input({ goalStarted: [word], minutesPerDay: 1, otherOverdue: 1e6, horizon: 120 }),
    );
    // The definition, day by day: memorized at the end of a day while the app's check says so.
    let lastHeld = -1;
    for (let i = 0; i < 120; i++) {
      if (isMemoryEstablished(word, fromDayKey(addDays(TODAY, i + 1))!)) lastHeld = i;
    }
    expect(lastHeld).toBeGreaterThan(0);
    expect(lastHeld).toBeLessThan(119);
    expect(coverageOn(forecast, addDays(TODAY, lastHeld))).toBe(1);
    expect(coverageOn(forecast, addDays(TODAY, lastHeld + 1))).toBe(0);
    // Reached at some point, but not held at the end.
    expect(chanceReachedBy(forecast, 1, addDays(TODAY, 119))).toBe(1);
    expect(chanceHeldOn(forecast, 1, addDays(TODAY, 119))).toBe(0);
  });
});

describe('the time already taken', () => {
  test('reviews of the library that did not fit today wait for tomorrow', () => {
    // A backlog of 200 answers with a 10-minute plan (75 a day): 125 wait for tomorrow, still
    // more than a day; 50 for the day after, which leaves room: the first word starts then.
    // (Were waiting reviews dropped, it would start tomorrow.)
    const base = { goalNotStarted: 1, minutesPerDay: 10 };
    const clear = firstLearningRange(forecastMemorization(input(base)))!;
    const backlog = firstLearningRange(
      forecastMemorization(input({ ...base, otherOverdue: 200 })),
    )!;
    expect(clear.likely).toBe(TODAY);
    expect(backlog.likely).toBe(addDays(TODAY, 2));
  });

  test("today's time already used leaves no room for today's reviews", () => {
    // Overdue (recall now below the line), memorized once reviewed: today if there is room.
    const overdue = reviewWord(30, 60);
    const base = { goalStarted: [overdue], minutesPerDay: 10, recallOdds: PERFECT };
    expect(coverageOn(forecastMemorization(input(base)), TODAY)).toBe(1);
    expect(coverageOn(forecastMemorization(input({ ...base, answeredToday: 75 })), TODAY)).toBe(0);
  });

  test("answers already given today use today's time", () => {
    const base = { goalNotStarted: 1, minutesPerDay: 10 };
    const used = firstLearningRange(forecastMemorization(input({ ...base, answeredToday: 75 })))!;
    expect(used.likely).toBe(addDays(TODAY, 1));
  });
});

describe('milestones and uncertainty', () => {
  const forecast = forecastMemorization(input({ goalNotStarted: 100, minutesPerDay: 15 }));

  test('first learning comes before 90%, 90% before 95%, 95% before 100% (each run)', () => {
    for (const run of forecast.runs) {
      expect(run.allStarted).not.toBeNull();
      const [p90, p95, p100] = run.reached;
      expect(p90).not.toBeNull();
      expect(run.allStarted!).toBeLessThanOrEqual(p90!);
      if (p95 !== null) expect(p90!).toBeLessThanOrEqual(p95);
      if (p100 !== null && p95 !== null) expect(p95).toBeLessThanOrEqual(p100);
    }
    expect(firstLearningRange(forecast)!.likely < reachedRange(forecast, 0.9)!.likely).toBe(true);
  });

  test('a range, not one day: "possibly as late as" is never before "likely"', () => {
    for (const target of [0.9, 0.95] as const) {
      const range = reachedRange(forecast, target)!;
      expect(range.late === null || range.late >= range.likely).toBe(true);
    }
  });

  test('reached at some point vs still held on a day: held is never more likely', () => {
    for (let d = 0; d < 365; d += 7) {
      const day = addDays(TODAY, d);
      expect(chanceHeldOn(forecast, 0.9, day)).toBeLessThanOrEqual(
        chanceReachedBy(forecast, 0.9, day),
      );
    }
  });

  test('"likely" is the day half the runs reach it; "possibly as late as" the day most (80%) do', () => {
    for (const target of [0.9, 0.95] as const) {
      const { likely, late } = reachedRange(forecast, target)!;
      expect(chanceReachedBy(forecast, target, likely)).toBeGreaterThanOrEqual(0.5);
      expect(chanceReachedBy(forecast, target, addDays(likely, -1))).toBeLessThan(0.5);
      expect(chanceReachedBy(forecast, target, late!)).toBeGreaterThanOrEqual(0.8);
      expect(chanceReachedBy(forecast, target, addDays(late!, -1))).toBeLessThan(0.8);
    }
  });

  test('a target not reached within the horizon has no date', () => {
    const short = forecastMemorization(
      input({ goalNotStarted: 100, minutesPerDay: 15, horizon: 10 }),
    );
    expect(reachedRange(short, 0.9)).toBeNull();
    expect(chanceReachedBy(short, 0.9, addDays(TODAY, 9))).toBe(0);
    expect(maintenanceMinutes(short, 0.9)).toBeNull();
  });

  test('a goal with no words has nothing to memorize and no date', () => {
    expect(reachedRange(forecastMemorization(input()), 0.9)).toBeNull();
  });

  test('maintenance: some daily review time after the target, less than while learning', () => {
    const upkeep = maintenanceMinutes(forecast, 0.9)!;
    expect(upkeep).toBeGreaterThan(0);
    const learning = dailyMinutes(forecast).slice(0, 7);
    expect(upkeep).toBeLessThan(Math.max(...learning));
  });

  test('new words by a day are spread until then, not all at once', () => {
    const lastNewDay = addDays(TODAY, 9);
    const by = forecastMemorization(
      input({ goalNotStarted: 50, minutesPerDay: null, newWords: { kind: 'by', lastNewDay } }),
    );
    expect(firstLearningRange(by)).toEqual({ likely: lastNewDay, late: lastNewDay });
  });

  test('new words by a day: all started by then when the time allows', () => {
    const lastNewDay = addDays(TODAY, 9);
    const by = forecastMemorization(
      input({ goalNotStarted: 50, minutesPerDay: 30, newWords: { kind: 'by', lastNewDay } }),
    );
    expect(firstLearningRange(by)!.late! <= lastNewDay).toBe(true);
  });
});

describe('determinism, sampling and the runner', () => {
  const big = input({
    goalStarted: Array.from({ length: 300 }, (_, k) =>
      reviewWord(1 + (k % 40), k % 10, 3 + (k % 6)),
    ),
    goalNotStarted: 300,
    minutesPerDay: 30,
    runs: 8,
  });

  test('the same inputs give the same forecast; another seed gives different runs', () => {
    const a = forecastMemorization(big);
    expect(forecastMemorization(big)).toEqual(a);
    expect(forecastMemorization({ ...big, seed: 99 }).runs).not.toEqual(a.runs);
  });

  test('every word (100%) has no date from a sample: it hinges on the hardest word', () => {
    const small = input({ goalNotStarted: 100, minutesPerDay: 20, horizon: 400, runs: 4 });
    expect(forecastMemorization({ ...small, maxWords: 100 }).sampled).toBe(false);
    const sampled = forecastMemorization({ ...small, maxWords: 50 });
    expect(sampled.sampled).toBe(true);
    expect(reachedRange(sampled, 1)).toBeNull();
    expect(reachedRange(sampled, 0.9)).not.toBeNull();
  });

  test('a sample of the words stays within five points of simulating every word', () => {
    const all = forecastMemorization({ ...big, maxWords: 600 });
    const sampled = forecastMemorization({ ...big, maxWords: 120 });
    for (const d of [7, 30, 60, 120, 240]) {
      const day = addDays(TODAY, d);
      expect(Math.abs(coverageOn(all, day) - coverageOn(sampled, day))).toBeLessThanOrEqual(0.05);
    }
  });

  test('the sample keeps weak and strong memories in proportion, whatever their order', () => {
    // Alternating weak and strong words: an even pick through them in this order would take
    // only one kind.
    const alternating = input({
      goalStarted: Array.from({ length: 200 }, (_, k) =>
        k % 2 ? reviewWord(60, 1) : reviewWord(2, 1),
      ),
      runs: 4,
    });
    const all = forecastMemorization({ ...alternating, maxWords: 200 });
    const sampled = forecastMemorization({ ...alternating, maxWords: 100 });
    expect(Math.abs(coverageOn(all, TODAY) - coverageOn(sampled, TODAY))).toBeLessThanOrEqual(0.05);
  });

  test('the runs come one at a time, and the async runner gives the same forecast', async () => {
    const steps = memorizationRuns({ ...big, runs: 4 });
    expect(steps.next()).toEqual({ value: 1, done: false });
    let pauses = 0;
    const forecast = await forecastMemorizationAsync(big, 0, async () => {
      pauses++;
    });
    expect(forecast).toEqual(forecastMemorization(big));
    expect(pauses).toBe(7); // between every two of the 8 runs
  });

  test("words started together don't all come due together: each is answered at its own moment", () => {
    // 40 new words, no time limit, never forgotten: if they moved as one, a later day would hold
    // all 40 reviews (40 × 8 s ≈ 5.3 minutes).
    const forecast = forecastMemorization(
      input({ goalNotStarted: 40, minutesPerDay: null, recallOdds: 1e9, runs: 1, horizon: 90 }),
    );
    const later = Array.from(forecast.runs[0].minutes).slice(5);
    expect(Math.max(...later)).toBeLessThan((40 * 8) / 60 - 1e-6);
    expect(later.filter((m) => m > 0).length).toBeGreaterThan(8);
  });

  test('a shorter simulation gives exactly the same days (runs are seeded one by one)', () => {
    const long = forecastMemorization({ ...big, horizon: 120 });
    const short = forecastMemorization({ ...big, horizon: 30 });
    short.runs.forEach((run, r) => {
      expect(Array.from(run.coverage)).toEqual(Array.from(long.runs[r].coverage.slice(0, 30)));
      expect(Array.from(run.minutes)).toEqual(Array.from(long.runs[r].minutes.slice(0, 30)));
    });
  });

  test('a forecast no longer wanted stops at its next pause', async () => {
    const controller = new AbortController();
    let pauses = 0;
    const cancelled = forecastMemorizationAsync(
      big,
      0,
      async () => {
        if (++pauses === 2) controller.abort();
      },
      controller.signal,
    );
    await expect(cancelled).rejects.toBeInstanceOf(ForecastCancelled);
    expect(pauses).toBe(2);
    // Already cancelled: no run at all.
    await expect(
      forecastMemorizationAsync(big, 0, async () => {}, controller.signal),
    ).rejects.toBeInstanceOf(ForecastCancelled);
  });
});

// ---- Calibration and validation against a learner whose memory is not FSRS's defaults ----

/** A seeded generator for the simulated learners (not the engine's). */
function learnerRandom(seed: number) {
  let a = seed;
  return () => (a = (a * 1103515245 + 12345) % 2147483648) / 2147483648;
}
const withOdds = (p: number, odds: number) => (p * odds) / (p * odds + (1 - p));

/**
 * A learner studying `words` new words, `perDay` a day, answering every due card each day at
 * midday through the app's scheduler. Their true chance of recall is FSRS's prediction with
 * their own odds factor, varied word by word (some words harder than others).
 */
function studyAsLearner(opts: {
  words: number;
  /** New words a day (or by day: 0 = the first day). */
  perDay: number | ((day: number) => number);
  days: number;
  odds: number;
  seed: number;
}) {
  const random = learnerRandom(opts.seed);
  const start = new Date(NOW.getTime() - opts.days * 86_400_000);
  const startDay = toDayKey(start);
  const cards: { id: string; progress: Progress; difficulty: number }[] = [];
  const history: PastReview[] = [];
  for (let d = 0; d < opts.days; d++) {
    const midday = fromDayKey(addDays(startDay, d))!;
    midday.setHours(12);
    const end = fromDayKey(addDays(startDay, d + 1))!;
    const perDay = typeof opts.perDay === 'number' ? opts.perDay : opts.perDay(d);
    for (let k = 0; k < perDay && cards.length < opts.words; k++) {
      cards.push({
        id: `w${cards.length}`,
        progress: {
          due: midday,
          stability: 0,
          difficulty: 0,
          scheduledDays: 0,
          learningSteps: 0,
          reps: 0,
          lapses: 0,
          state: 0,
          lastReview: null,
        },
        // Harder and easier words: a quarter at half the odds, a quarter at double.
        difficulty: [0.5, 1, 1, 2][cards.length % 4],
      });
    }
    for (const card of cards) {
      let guard = 0;
      while (card.progress.due < end && guard++ < 20) {
        const at = card.progress.due > midday ? card.progress.due : midday;
        let grade: 'good' | 'again' = 'good';
        if (card.progress.state === 2) {
          const p = withOdds(recallAt(card.progress, at), opts.odds * card.difficulty);
          if (random() >= p) grade = 'again';
        }
        const stateBefore = card.progress.state;
        card.progress = review(card.progress, grade, at).progress;
        history.push({
          cardId: card.id,
          rating: grade === 'good' ? 3 : 1,
          stateBefore,
          stability: card.progress.stability,
          reviewedAt: at,
        });
      }
    }
  }
  return { cards, history, random };
}

describe("calibration from the learner's answers", () => {
  test('too few reviews: FSRS as is', () => {
    expect(recallCalibration([])).toBe(1);
    const { history } = studyAsLearner({ words: 3, perDay: 3, days: 10, odds: 0.3, seed: 1 });
    expect(recallCalibration(history)).toBe(1);
  });

  test('a learner who forgets more than FSRS predicts gets a factor below 1; one who forgets less, above', () => {
    const weak = studyAsLearner({ words: 300, perDay: 10, days: 60, odds: 0.4, seed: 2 });
    const strong = studyAsLearner({ words: 300, perDay: 10, days: 60, odds: 2.5, seed: 3 });
    const typical = studyAsLearner({ words: 300, perDay: 10, days: 60, odds: 1, seed: 4 });
    expect(recallCalibration(weak.history)).toBeLessThan(0.75);
    expect(recallCalibration(strong.history)).toBeGreaterThan(1.4);
    expect(Math.abs(Math.log(recallCalibration(typical.history)))).toBeLessThan(0.25);
  });
});

describe('calibration reads the answers as the app records them', () => {
  const typical = studyAsLearner({ words: 300, perDay: 10, days: 60, odds: 1, seed: 4 });
  const base = recallCalibration(typical.history);

  test('"Hard" is still recalled: recording some recalls as Hard changes nothing', () => {
    const withHard = typical.history.map((r, k) =>
      r.rating === 3 && k % 2 ? { ...r, rating: 2 } : r,
    );
    expect(recallCalibration(withHard)).toBeCloseTo(base, 10);
  });

  test('answers while first learning a word are not recall of a memory: they are left out', () => {
    // A day after first meeting it, still in its learning steps, a word is answered "Again".
    const learning = typical.history.flatMap((r) =>
      r.stateBefore === 0
        ? [
            { ...r, cardId: `${r.cardId}-l`, stateBefore: 0 },
            {
              ...r,
              cardId: `${r.cardId}-l`,
              rating: 1,
              stateBefore: 1,
              reviewedAt: new Date(r.reviewedAt.getTime() + 86_400_000),
            },
          ]
        : [],
    );
    expect(recallCalibration([...typical.history, ...learning])).toBeCloseTo(base, 10);
  });
});

describe('calibration is robust to unusual answers (P1)', () => {
  // Requirements (docs/development-plan.md, P1): Again answers stay evidence; one unusual
  // sitting can't outweigh weeks of ordinary study; too little history is provisional; a
  // consistently forgetful record is believed.
  const steady = studyAsLearner({ words: 300, perDay: 10, days: 60, odds: 1, seed: 4 });

  /** One sitting yesterday evening: `n` words already in long-term review marked Again, early. */
  function withSittingOfAgain(n: number): PastReview[] {
    const at0 = new Date(NOW.getTime() - 14 * 3_600_000); // yesterday, 18:00
    const extra: PastReview[] = [];
    for (const card of steady.cards) {
      if (extra.length >= n) break;
      if (card.progress.state !== 2 || card.progress.lastReview! >= at0) continue;
      const at = new Date(at0.getTime() + extra.length * 5000);
      extra.push({
        cardId: card.id,
        rating: 1,
        stateBefore: 2,
        stability: review(card.progress, 'again', at).progress.stability,
        reviewedAt: at,
      });
    }
    expect(extra).toHaveLength(n);
    return [...steady.history, ...extra];
  }

  test('a steady record is personal, close to FSRS, almost nothing set aside', () => {
    const c = calibrate(steady.history);
    expect(c.confidence).toBe('personal');
    // Days when many words come due together are capped a little; nothing more.
    expect(c.reviews - c.evidence).toBeLessThan(0.05 * c.reviews);
    expect(Math.abs(Math.log(c.odds))).toBeLessThan(0.25);
  });

  test('Again answers in one sitting still count: they lower the factor', () => {
    expect(calibrate(withSittingOfAgain(60)).odds).toBeLessThan(calibrate(steady.history).odds);
  });

  test('one sitting counts no more than a busy day: a larger one moves the factor no further', () => {
    const some = calibrate(withSittingOfAgain(60));
    const many = calibrate(withSittingOfAgain(150));
    // Most of the sitting is set aside (it counts as twice a typical day).
    const before = calibrate(steady.history);
    expect(many.reviews - many.evidence - (before.reviews - before.evidence)).toBeGreaterThan(100);
    expect(Math.abs(Math.log(many.odds) - Math.log(some.odds))).toBeLessThan(0.05);
  });

  test("one sitting doesn't turn weeks of steady study into a forgetful learner", () => {
    // Before: 150 Agains in an evening took a steady learner below a factor of 0.4.
    expect(calibrate(withSittingOfAgain(150)).odds).toBeGreaterThan(0.6);
  });

  test('a card answered again and again on one day counts once', () => {
    // The same long-term review recorded five times at once (e.g. tapped repeatedly). (Taps at
    // later moments would be later answers: the next review's time since it would change.)
    const repeated = steady.history.flatMap((r) =>
      r.stateBefore === 2
        ? [
            r,
            ...[1, 2, 3, 4].map((k) => ({
              ...r,
              reviewedAt: new Date(r.reviewedAt.getTime() + k * 0),
            })),
          ]
        : [r],
    );
    expect(calibrate(repeated).odds).toBeCloseTo(calibrate(steady.history).odds, 10);
  });

  test('too little evidence is provisional: few reviews, or reviews from only a few days', () => {
    // Enough to calibrate at all, over more than two weeks, but fewer than 100 reviews.
    const fewReviews = studyAsLearner({ words: 30, perDay: 2, days: 40, odds: 1, seed: 5 });
    expect(calibrate(fewReviews.history).reviews).toBeGreaterThanOrEqual(30);
    expect(calibrate(fewReviews.history).evidence).toBeLessThan(100);
    expect(calibrate(fewReviews.history).days).toBeGreaterThanOrEqual(14);
    expect(calibrate(fewReviews.history).confidence).toBe('provisional');
    // Many answers, but all within ten days: a bad week can't be told from a weak memory yet.
    const shortSpan = studyAsLearner({ words: 200, perDay: 40, days: 10, odds: 1, seed: 6 });
    expect(calibrate(shortSpan.history).evidence).toBeGreaterThanOrEqual(100);
    expect(calibrate(shortSpan.history).confidence).toBe('provisional');
  });

  test('reviews that grow as the library grows are ordinary: nothing set aside', () => {
    // 15 new words a day for two months: daily reviews keep growing, from a few to dozens.
    const growing = studyAsLearner({ words: 900, perDay: 15, days: 60, odds: 1, seed: 8 });
    const c = calibrate(growing.history);
    expect(c.reviews - c.evidence).toBeLessThan(0.05 * c.reviews);
  });

  test('studying more from some day on is ordinary too: the busier weeks are not set aside', () => {
    // A light month (2 new words a day), then a busy one (20 a day): days are compared with the
    // days around them, not with the light month.
    const stepUp = studyAsLearner({
      words: 700,
      perDay: (d) => (d < 30 ? 2 : 20),
      days: 60,
      odds: 1,
      seed: 9,
    });
    const c = calibrate(stepUp.history);
    expect(c.reviews - c.evidence).toBeLessThan(0.05 * c.reviews);
  });

  test('no reviews at all: FSRS as is, provisional', () => {
    expect(calibrate([])).toEqual({
      odds: 1,
      confidence: 'provisional',
      reviews: 0,
      evidence: 0,
      days: 0,
    });
  });

  test('forgetting spread over many days and words is believed: personal and low', () => {
    const weak = studyAsLearner({ words: 300, perDay: 10, days: 60, odds: 0.35, seed: 7 });
    const c = calibrate(weak.history);
    expect(c.confidence).toBe('personal');
    expect(c.reviews - c.evidence).toBeLessThan(0.05 * c.reviews);
    expect(c.odds).toBeLessThan(0.6);
  });
});

describe("validation: forecasts from a learner's real history match what then happens", () => {
  // A learner who forgets much more than FSRS's defaults predict, with words of varied
  // difficulty, studies 12 new words a day for two weeks. The engine forecasts the next 60 days
  // from that history (new words at the same pace); the learner then goes on studying, and the
  // forecast is compared with what actually happened.
  test('coverage 60 days ahead: calibrated within 5 points; FSRS as is far too optimistic', () => {
    const odds = 0.3;
    const total = 240;
    const learner = studyAsLearner({ words: total, perDay: 12, days: 14, odds, seed: 12 });
    const snapshot = learner.cards.map((c) => c.progress);
    const left = total - snapshot.length;
    const forecastWith = (recallOdds: number) =>
      forecastMemorization(
        input({
          goalStarted: snapshot,
          goalNotStarted: left,
          recallOdds,
          horizon: 61,
          runs: 24,
          maxWords: total,
          newWords: { kind: 'by', lastNewDay: addDays(TODAY, Math.ceil(left / 12) - 1) },
        }),
      );
    const calibrated = forecastWith(recallCalibration(learner.history));
    const uncalibrated = forecastWith(1);

    // What happens: the same learner goes on (12 new words a day, every due card at midday).
    let started = snapshot.length;
    for (let d = 0; d < 60; d++) {
      const midday = fromDayKey(addDays(TODAY, d))!;
      midday.setHours(d === 0 ? 8 : 12);
      const end = fromDayKey(addDays(TODAY, d + 1))!;
      for (let n = 0; n < 12 && started < total; n++, started++) {
        learner.cards.push({
          id: `w${started}`,
          progress: {
            due: midday,
            stability: 0,
            difficulty: 0,
            scheduledDays: 0,
            learningSteps: 0,
            reps: 0,
            lapses: 0,
            state: 0,
            lastReview: null,
          },
          difficulty: [0.5, 1, 1, 2][started % 4],
        });
      }
      for (const card of learner.cards) {
        let guard = 0;
        while (card.progress.due < end && guard++ < 20) {
          const at = card.progress.due > midday ? card.progress.due : midday;
          let grade: 'good' | 'again' = 'good';
          if (card.progress.state === 2) {
            const p = withOdds(recallAt(card.progress, at), odds * card.difficulty);
            if (learner.random() >= p) grade = 'again';
          }
          card.progress = review(card.progress, grade, at).progress;
        }
      }
    }
    const day = addDays(TODAY, 59);
    const end = fromDayKey(addDays(TODAY, 60))!;
    const actual = learner.cards.filter((c) => isMemoryEstablished(c.progress, end)).length / total;
    expect(Math.abs(coverageOn(calibrated, day) - actual)).toBeLessThanOrEqual(0.05);
    expect(coverageOn(uncalibrated, day) - actual).toBeGreaterThan(0.15);
  });
});
