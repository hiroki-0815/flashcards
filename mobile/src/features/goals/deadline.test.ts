// Deadline feasibility (M2). Expectations come from docs/development-plan.md (M2): a deadline is
// the target memorized and *held* on that day; first learning is a separate milestone; more
// minutes are suggested only when they meaningfully help; a deadline that elapsed time alone
// can't meet says so; 100% gives nothing the engine can't estimate.
import { addDays, toDayKey } from './goalPlan';
import {
  checkDeadline,
  LIKELY_CHANCE,
  MAX_SUGGESTED_MINUTES,
  type DeadlineCheck,
  type Simulate,
} from './deadline';
import {
  chanceHeldOn,
  forecastMemorization,
  type MemorizationForecast,
  type MemorizationInput,
} from './memorization';

const NOW = new Date(2026, 11, 7, 8, 0);
const TODAY = toDayKey(NOW);
const PACE = { secondsPerAnswer: 8, answersPerNewCard: 3 };

const base = (over: Partial<MemorizationInput> = {}): MemorizationInput => ({
  now: NOW,
  goalStarted: [],
  goalNotStarted: 60,
  otherAnswers: [],
  otherOverdue: 0,
  answeredToday: 0,
  minutesPerDay: 15,
  pace: PACE,
  retention: 0.9,
  newWords: { kind: 'ownPace' },
  horizon: 200,
  runs: 16,
  maxWords: 60,
  ...over,
});

/** The real engine, run synchronously. */
const engine: Simulate = async (input) => forecastMemorization(input);

function estimable(check: DeadlineCheck) {
  if (!check.estimable) throw new Error('expected an estimate');
  return check;
}

// ---- Logic, with made-up forecasts whose answers are known --------------------------------

/**
 * A forecast whose runs' coverage on day i is `curve(i, run)`; `runs` runs. Coverage is what the
 * checks read (held = coverage on the day; reached = the first day at or above the target).
 */
function madeUp(
  curve: (day: number, run: number) => number,
  opts: { runs?: number; horizon?: number; totalWords?: number; sampled?: boolean } = {},
): MemorizationForecast {
  const runs = opts.runs ?? 10;
  const horizon = opts.horizon ?? 200;
  return {
    today: TODAY,
    horizon,
    totalWords: opts.totalWords ?? 100,
    sampled: opts.sampled ?? false,
    runs: Array.from({ length: runs }, (_, r) => {
      const coverage = Float32Array.from({ length: horizon }, (_, i) => curve(i, r));
      const reached = [0.9, 0.95, 1].map((t) => {
        const i = coverage.findIndex((c) => c >= t - 1e-6);
        return i < 0 ? null : i;
      });
      return {
        coverage,
        reached,
        allStarted: 0,
        allMemorizedOnce: null,
        completed: null,
        words: [],
        minutes: new Float32Array(horizon),
        newWords: new Float32Array(horizon),
      };
    }),
  };
}

/** A rising curve: 0 until `start`, then up by `perDay` each day, capped at 1. */
const rising = (start: number, perDay: number) => (day: number) =>
  Math.min(1, Math.max(0, (day - start) * perDay));

describe('what a deadline means', () => {
  test('the target must be held on the deadline: reaching it earlier and losing it is not enough', async () => {
    // Every run reaches 90% on day 10, then forgetting drops it to 85% from day 15.
    const dips = madeUp((d) => (d < 10 ? 0.5 : d < 15 ? 0.92 : 0.85));
    const check = estimable(
      await checkDeadline(
        { base: base(), deadline: addDays(TODAY, 20), target: 0.9 },
        async () => dips,
      ),
    );
    expect(check.reachedChance).toBe(1);
    expect(check.chance).toBe(0);
    expect(check.likelihood).toBe('unlikely');
  });

  test('the chance is the share of runs at the target on the deadline', async () => {
    // 7 of 10 runs at 90% on day 30.
    const f = madeUp((d, r) => (d >= 30 && r < 7 ? 0.9 : 0.6));
    const check = estimable(
      await checkDeadline(
        { base: base(), deadline: addDays(TODAY, 30), target: 0.9 },
        async () => f,
      ),
    );
    expect(check.chance).toBeCloseTo(0.7, 10);
    expect(check.likelihood).toBe('possible');
  });

  test('what is realistic on the deadline is the median share memorized, as words', async () => {
    const f = madeUp((d, r) => (d === 30 ? 0.4 + r * 0.02 : 0.1), { totalWords: 200 });
    const check = estimable(
      await checkDeadline(
        { base: base(), deadline: addDays(TODAY, 30), target: 0.9 },
        async () => f,
      ),
    );
    // Runs at 0.40, 0.42, … 0.58: the median (the 5th of 10) is 0.48 → 96 of 200 words.
    expect(check.realistic.coverage).toBeCloseTo(0.48, 5);
    expect(check.realistic.words).toBe(96);
  });

  test('half the runs is possible; fewer is unlikely', async () => {
    const half = madeUp((d, r) => (r < 5 ? 0.9 : 0.6));
    const fewer = madeUp((d, r) => (r < 4 ? 0.9 : 0.6));
    const at = async (f: MemorizationForecast) =>
      estimable(
        await checkDeadline(
          { base: base(), deadline: addDays(TODAY, 30), target: 0.9 },
          async () => f,
        ),
      );
    expect((await at(half)).likelihood).toBe('possible');
    expect((await at(fewer)).likelihood).toBe('unlikely');
  });

  test('a likely deadline needs no alternatives and gives no reason', async () => {
    const f = madeUp(rising(0, 0.05));
    const check = estimable(
      await checkDeadline(
        { base: base(), deadline: addDays(TODAY, 40), target: 0.9 },
        async () => f,
      ),
    );
    expect(check.likelihood).toBe('likely');
    expect(check.reason).toBeNull();
    expect(check.alternatives).toEqual([]);
  });
});

describe('why a deadline is unlikely, and what to suggest', () => {
  // A made-up learner whose coverage rises faster with more minutes, up to a ceiling set by
  // elapsed days: with no limit, `unlimitedPerDay` a day. Runs differ: run r rises at
  // (0.8 + 0.04 r) times the rate, so 8 of 10 runs (likely) need 0.88 times it.
  const simulator =
    (perMinute: (minutes: number) => number, unlimitedPerDay: number): Simulate =>
    async (input) => {
      const rate = input.minutesPerDay === null ? unlimitedPerDay : perMinute(input.minutesPerDay);
      return madeUp((d, r) => Math.min(1, d * rate * (0.8 + 0.04 * r)), {
        horizon: input.horizon,
      });
    };

  test('more minutes are suggested when time is the limit: the fewest (in 5-minute steps) that make it likely', async () => {
    // 90% on day 30 in 8 of 10 runs needs 30 × rate × 0.88 ≥ 0.9: rate ≥ 0.0341, at 0.001 a
    // minute 34.1 minutes → 35 (8 runs); 30 minutes gets 5 runs.
    const sim = simulator((m) => m * 0.001, 0.1);
    const check = estimable(
      await checkDeadline({ base: base(), deadline: addDays(TODAY, 30), target: 0.9 }, sim),
    );
    expect(check.reason).toBe('time');
    expect(check.alternatives).toContainEqual({
      kind: 'moreMinutes',
      minutesPerDay: 35,
      chance: 0.8,
    });
  });

  test('when elapsed days are the limit, more minutes are not suggested and the reason says so', async () => {
    // Minutes barely matter: even unlimited time (0.02 a day) holds 90% in no run on day 30.
    const sim = simulator((m) => 0.019 + m * 0.00001, 0.02);
    const check = estimable(
      await checkDeadline({ base: base(), deadline: addDays(TODAY, 30), target: 0.9 }, sim),
    );
    expect(check.reason).toBe('consolidation');
    expect(check.alternatives.some((a) => a.kind === 'moreMinutes')).toBe(false);
    // A later day is what helps: the first day 90% is held in 8 of 10 runs with the current
    // minutes (0.01915 a day): d × 0.01915 × 0.88 ≥ 0.9 → day 54.
    const later = check.alternatives.find((a) => a.kind === 'laterDay');
    expect(later).toEqual({ kind: 'laterDay', day: addDays(TODAY, 54), chance: 0.8 });
  });

  test('more time helps but even unlimited time is not enough: both, and no minutes suggested', async () => {
    // 15 min: 0.01 a day (no run at 90% on day 30); unlimited: 0.03 a day (5 of 10 runs).
    const sim = simulator((m) => m * (0.01 / 15), 0.03);
    const check = estimable(
      await checkDeadline({ base: base(), deadline: addDays(TODAY, 30), target: 0.9 }, sim),
    );
    expect(check.reason).toBe('both');
    expect(check.alternatives.some((a) => a.kind === 'moreMinutes')).toBe(false);
  });

  test('more minutes are never suggested beyond what is realistic a day', async () => {
    // Needs 0.03 a day, at 0.0001 a minute: 300 minutes.
    const sim = simulator((m) => m * 0.0001, 0.1);
    const check = estimable(
      await checkDeadline({ base: base(), deadline: addDays(TODAY, 30), target: 0.9 }, sim),
    );
    expect(check.reason).toBe('time');
    expect(check.alternatives.some((a) => a.kind === 'moreMinutes')).toBe(false);
    expect(MAX_SUGGESTED_MINUTES).toBeLessThan(300);
  });

  test('fewer words: a smaller goal is suggested only after its own simulation shows it likely', async () => {
    // Coverage depends on the goal's size: 60 new words reach 0.5 on day 30; fewer words, more.
    const sim: Simulate = async (input) => {
      const share = Math.min(1, 30 / input.goalNotStarted);
      return madeUp((d) => (d >= 30 ? share : 0), { totalWords: input.goalNotStarted });
    };
    const check = estimable(
      await checkDeadline({ base: base(), deadline: addDays(TODAY, 30), target: 0.9 }, sim),
    );
    const fewer = check.alternatives.find((a) => a.kind === 'fewerWords');
    expect(fewer).toBeDefined();
    // Whatever size it suggests, that size is likely in the same simulation.
    const words = fewer!.kind === 'fewerWords' ? fewer!.words : 0;
    expect(words).toBeLessThan(60);
    expect(Math.min(1, 30 / words)).toBeGreaterThanOrEqual(0.9);
  });

  test('the fewest minutes are found exactly, whatever they are', async () => {
    // Each needed rate: the fewest 5-minute step m with m × perMinute × 30 × 0.88 ≥ 0.9.
    for (const needed of [20, 25, 40, 55, 70, 85, 100, 115, 120]) {
      const perMinute = 0.9 / (30 * 0.88 * (needed - 2.5));
      const check = estimable(
        await checkDeadline(
          { base: base(), deadline: addDays(TODAY, 30), target: 0.9 },
          simulator((m) => m * perMinute, 1),
        ),
      );
      const more = check.alternatives.find((a) => a.kind === 'moreMinutes');
      expect(more && more.kind === 'moreMinutes' ? more.minutesPerDay : null).toBe(needed);
    }
  });

  test('more minutes that help but still leave it unlikely are not suggested', async () => {
    // 120 minutes (the most suggested) gets 5 of 10 runs: better, not likely.
    const sim = simulator((m) => m * 0.00025, 1);
    const check = estimable(
      await checkDeadline({ base: base(), deadline: addDays(TODAY, 30), target: 0.9 }, sim),
    );
    expect(check.reason).toBe('time');
    expect(check.alternatives.some((a) => a.kind === 'moreMinutes')).toBe(false);
  });

  test('more minutes are not suggested for a small gain, even if it crosses into likely', async () => {
    // Runs rise at 0.8 + 0.04 r; on day 30 the plan (rate 0.0327) holds 90% in 7 runs; 20
    // minutes (0.0341) in 8: likely, but only 0.1 more.
    const sim = simulator((m) => (m <= 15 ? 0.0327 : 0.0341), 1);
    const check = estimable(
      await checkDeadline({ base: base(), deadline: addDays(TODAY, 30), target: 0.9 }, sim),
    );
    expect(check.chance).toBeCloseTo(0.7, 10);
    expect(check.alternatives.some((a) => a.kind === 'moreMinutes')).toBe(false);
  });

  test('fewer words are not suggested when even a smaller goal is not likely', async () => {
    // However few the words, coverage stays at half.
    const sim: Simulate = async (input) => madeUp(() => 0.5, { totalWords: input.goalNotStarted });
    const check = estimable(
      await checkDeadline({ base: base(), deadline: addDays(TODAY, 30), target: 0.9 }, sim),
    );
    expect(check.alternatives.some((a) => a.kind === 'fewerWords')).toBe(false);
  });

  test('a later day far past the deadline is still found (the whole horizon is searched)', async () => {
    // 0.0045 a day: 8 of 10 runs hold 90% when d × 0.0045 × 0.88 ≥ 0.9 → day 228 (horizon 365).
    const sim = simulator(() => 0.0045, 0.0045);
    const check = estimable(
      await checkDeadline(
        { base: base({ horizon: 365 }), deadline: addDays(TODAY, 30), target: 0.9 },
        sim,
      ),
    );
    expect(check.alternatives.find((a) => a.kind === 'laterDay')).toEqual({
      kind: 'laterDay',
      day: addDays(TODAY, 228),
      chance: 0.8,
    });
  });

  test('no later day within the horizon: none is invented', async () => {
    const sim = simulator(() => 0.001, 0.001);
    const check = estimable(
      await checkDeadline({ base: base(), deadline: addDays(TODAY, 30), target: 0.9 }, sim),
    );
    expect(check.alternatives.some((a) => a.kind === 'laterDay')).toBe(false);
  });
});

describe('how new words are spread before a deadline', () => {
  // Coverage on day 30 by how new words start: the gentle spread (to four fifths of the days),
  // halfway, or as soon as they fit. Run r adds 0.02 r.
  const bySpread =
    (gentle: number, halfway: number, soonest: number): Simulate =>
    async (input) => {
      const level =
        input.newWords.kind === 'ownPace'
          ? soonest
          : input.newWords.lastNewDay === addDays(TODAY, 24)
            ? gentle
            : halfway;
      return madeUp((d, r) => (d >= 30 ? level + 0.02 * r : 0));
    };
  const plan = async (sim: Simulate) =>
    estimable(
      await checkDeadline({ base: base(), deadline: addDays(TODAY, 30), target: 0.9 }, sim),
    );

  test('the gentle spread when it is already likely', async () => {
    // Likely (8 of 10 runs) even though starting sooner would hold it in every run.
    const check = await plan(bySpread(0.86, 0.95, 1));
    expect(check.likelihood).toBe('likely');
    expect(check.newWords).toEqual({ kind: 'by', lastNewDay: addDays(TODAY, 24) });
  });

  test('sooner when that holds the target more often; halfway if it is as good', async () => {
    expect((await plan(bySpread(0.7, 0.8, 0.8))).newWords).toEqual({
      kind: 'by',
      lastNewDay: addDays(TODAY, 15),
    });
    expect((await plan(bySpread(0.7, 0.72, 0.8))).newWords).toEqual({ kind: 'ownPace' });
  });

  test("a saved goal's rule is judged as it is, never chosen again (Today runs it)", async () => {
    // Starting sooner would hold it in more runs, but the goal was saved with the gentle spread.
    const saved = { kind: 'by' as const, lastNewDay: addDays(TODAY, 24) };
    const check = estimable(
      await checkDeadline(
        { base: base(), deadline: addDays(TODAY, 30), target: 0.9, newWords: saved },
        bySpread(0.7, 0.8, 1),
      ),
    );
    expect(check.newWords).toEqual(saved);
    expect(check.likelihood).toBe('unlikely');
  });

  test('the gentle spread when starting sooner does not help', async () => {
    expect((await plan(bySpread(0.75, 0.7, 0.75))).newWords).toEqual({
      kind: 'by',
      lastNewDay: addDays(TODAY, 24),
    });
  });
});

describe('every word (100%)', () => {
  test('a goal larger than the sample gives no chance at all', async () => {
    const f = madeUp(rising(0, 0.05), { sampled: true });
    const check = await checkDeadline(
      { base: base(), deadline: addDays(TODAY, 40), target: 1 },
      async () => f,
    );
    expect(check).toEqual({ estimable: false, deadline: addDays(TODAY, 40), target: 1 });
  });

  test('a sampled goal still gives 90% and 95%', async () => {
    const f = madeUp(rising(0, 0.05), { sampled: true });
    for (const target of [0.9, 0.95] as const) {
      const check = await checkDeadline(
        { base: base(), deadline: addDays(TODAY, 40), target },
        async () => f,
      );
      expect(check.estimable).toBe(true);
    }
  });
});

describe('with the real engine', () => {
  test('a deadline that only allows studying every word once is unlikely: first learning is not memorizing', async () => {
    // 60 words, an hour a day, a week: every word is studied in time, none is memorized.
    const check = estimable(
      await checkDeadline(
        { base: base({ minutesPerDay: 60 }), deadline: addDays(TODAY, 6), target: 0.9 },
        engine,
      ),
    );
    expect(check.firstLearning).not.toBeNull();
    expect(check.firstLearning!.likely <= addDays(TODAY, 6)).toBe(true);
    expect(check.likelihood).toBe('unlikely');
    expect(check.reason).toBe('consolidation');
    expect(check.alternatives.some((a) => a.kind === 'moreMinutes')).toBe(false);
    expect(check.alternatives.some((a) => a.kind === 'laterDay')).toBe(true);
  });

  test('too little time a day: the suggested minutes really make the deadline likely, 5 fewer do not', async () => {
    const input = base({ goalNotStarted: 120, maxWords: 120, minutesPerDay: 3, horizon: 80 });
    const deadline = addDays(TODAY, 45);
    const check = estimable(await checkDeadline({ base: input, deadline, target: 0.9 }, engine));
    expect(check.likelihood).not.toBe('likely');
    expect(check.reason).toBe('time');
    const more = check.alternatives.find((a) => a.kind === 'moreMinutes');
    expect(more).toBeDefined();
    const minutes = more!.kind === 'moreMinutes' ? more!.minutesPerDay : 0;
    const heldWith = (m: number) =>
      chanceHeldOn(
        forecastMemorization({ ...input, minutesPerDay: m, newWords: { kind: 'ownPace' } }),
        0.9,
        deadline,
      );
    expect(heldWith(minutes)).toBeGreaterThanOrEqual(LIKELY_CHANCE);
    if (minutes - 5 > 3) expect(heldWith(minutes - 5)).toBeLessThan(LIKELY_CHANCE);
  });

  test('a generous deadline is likely', async () => {
    const check = estimable(
      await checkDeadline(
        {
          base: base({ goalNotStarted: 30, maxWords: 30, minutesPerDay: 20 }),
          deadline: addDays(TODAY, 150),
          target: 0.9,
        },
        engine,
      ),
    );
    expect(check.likelihood).toBe('likely');
    expect(check.alternatives).toEqual([]);
  });
});
