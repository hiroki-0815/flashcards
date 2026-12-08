// The planning result (P2). Requirements (docs/development-plan.md, P2; the approval of
// 2026-12-08): the recommended daily time is the smallest choice that gets nearly the outcome
// of unlimited time (compared run by run, within a share of the memorization period); more time
// is offered only when it meaningfully helps; what holds the plan back is found by removing
// each cause in turn (time, other reviews, the learner's own memory, a too-short record) and
// "memories need time" when nothing else does; a short record that looks hopeless gives no date
// of its own but a learner with usual memory's plan, labelled; genuine forgetting is believed;
// deadlines only when given; few simulations, each only as long as the answer needs.
//
// Most tests use a model of the engine whose dates follow a simple formula, so each expected
// value can be worked out by hand: a plan takes `consolidation + work / free minutes` days
// (free: the daily time minus the rest of the library's reviews), divided by a memory factor
// (recall odds cubed; squared with the high memory target), each run a little earlier or later
// (−2…+2 days). The last tests run the real engine.
import { createForecastCache } from './forecastCache';
import { addDays, toDayKey } from './goalPlan';
import {
  forecastMemorization,
  TARGETS,
  type MemorizationForecast,
  type MemorizationInput,
} from './memorization';
import {
  isNear,
  NEAR_SHARE,
  planMemorization,
  PLAN_MINUTES,
  type PlanInput,
} from './memorizationPlan';

const NOW = new Date(2026, 11, 8, 9, 0);
const today = toDayKey(NOW);
const RUNS = 32;
const SECONDS = 8;

const baseInput = (over: Partial<MemorizationInput> = {}): MemorizationInput => ({
  now: NOW,
  goalStarted: [],
  goalNotStarted: 100,
  otherAnswers: new Array(365).fill(0),
  otherOverdue: 0,
  answeredToday: 0,
  minutesPerDay: null,
  pace: { secondsPerAnswer: SECONDS, answersPerNewCard: 3 },
  retention: 0.9,
  newWords: { kind: 'ownPace' },
  horizon: 365,
  ...over,
});

/** Days to 90% in the model (Infinity: never). */
function modelDays(
  input: MemorizationInput,
  consolidation: number,
  work: number,
  highTargetHelps = true,
): number {
  const odds = input.recallOdds ?? 1;
  const memory = input.retention >= 0.95 && highTargetHelps ? odds ** 2 : odds ** 3;
  const otherMinutes = ((input.otherAnswers[0] ?? 0) + input.otherOverdue) * (SECONDS / 60);
  const free = input.minutesPerDay === null ? Infinity : input.minutesPerDay - otherMinutes;
  if (free <= 0) return Infinity;
  return (consolidation + (work * input.goalNotStarted) / 100 / free) / memory;
}

/** The model as a forecast: run r reaches 90% on its day (95% 10% later, 100% 30% later). */
function modelForecast(
  input: MemorizationInput,
  consolidation: number,
  work: number,
  highTargetHelps = true,
): MemorizationForecast {
  const days = modelDays(input, consolidation, work, highTargetHelps);
  const runs = Array.from({ length: RUNS }, (_, r) => {
    const d = days === Infinity ? Infinity : Math.max(1, Math.round(days + (r % 5) - 2));
    const coverage = new Float32Array(input.horizon);
    for (let i = 0; i < input.horizon; i++) {
      coverage[i] =
        d === Infinity ? 0 : Math.min(1, i < d ? (0.9 * i) / d : 0.9 + (i - d) / (3 * d));
    }
    const at = (share: number) => {
      const day = d * share;
      return day < input.horizon ? Math.ceil(day) : null;
    };
    return {
      coverage,
      reached: [at(1), at(1.1), at(1.3)],
      allStarted: null,
      minutes: new Float32Array(input.horizon),
    };
  });
  return {
    today: toDayKey(input.now),
    horizon: input.horizon,
    totalWords: input.goalNotStarted,
    sampled: false,
    runs,
  };
}

/** A model engine behind the real cache; `inputs` records every simulation actually run. */
function modelEngine(consolidation: number, work: number, highTargetHelps = true) {
  const inputs: MemorizationInput[] = [];
  const cache = createForecastCache(async (input) => {
    inputs.push(input);
    return modelForecast(input, consolidation, work, highTargetHelps);
  });
  return { simulate: (i: MemorizationInput) => cache.forecast(i), inputs };
}

const plan = (
  engine: ReturnType<typeof modelEngine>,
  over: Partial<Omit<PlanInput, 'base'>> & { base?: Partial<MemorizationInput> } = {},
) =>
  planMemorization(
    {
      target: 0.9,
      minutes: null,
      confidence: 'personal',
      ...over,
      base: baseInput(over.base),
    },
    engine.simulate,
  );

const day = (n: number) => addDays(today, n);

describe('the recommended daily time (diminishing returns)', () => {
  test('the smallest choice whose date is within the near share of the earliest period', async () => {
    // Unlimited: 30 days (runs 28–32). Tolerance: 15% of 30 = 4.5 → 5 days. 15 min: 30 + 100/15
    // = 36.7 days (6.7 later: too late); 20 min: 35 (5 later: near). So 20.
    expect(NEAR_SHARE).toBe(0.15);
    const p = await plan(modelEngine(30, 100));
    expect(p.earliest).toEqual({ likely: day(30), late: day(31) });
    expect(p.recommendedMinutes).toBe(20);
    expect(p.minutes).toBe(20);
    expect(p.reached?.likely).toBe(day(35));
    expect(p.moreTimeHelps).toBe(false);
    expect(p.limits).toEqual(['consolidation']);
  });

  test('more time is not recommended when memories need the time anyway', async () => {
    // Little work: even 5 min is 30 + 2 days. The shortest choice, and an hour gains nothing.
    const engine = modelEngine(30, 10);
    expect((await plan(engine)).recommendedMinutes).toBe(PLAN_MINUTES[0]);
    const hour = await plan(engine, { minutes: 60 });
    expect(hour.moreTimeHelps).toBe(false);
    expect(hour.limits).toEqual(['consolidation']);
  });

  test("the learner's smaller time: a later date, and more time is said to help", async () => {
    // 10 min: 30 + 10 = 40 days (10 later than unlimited).
    const p = await plan(modelEngine(30, 100), { minutes: 10 });
    expect(p.minutes).toBe(10);
    expect(p.recommendedMinutes).toBe(20);
    expect(p.reached?.likely).toBe(day(40));
    expect(p.moreTimeHelps).toBe(true);
    expect(p.limits).toEqual(['time']);
  });

  test('when not even an hour comes near unlimited time: nearly what an hour gets', async () => {
    // Much work: 60 min = 30 + 16.7 = 46.7 days; 45 min = 52.2 (5.5 later, within 15% of 47 =
    // 7); 30 min = 63.3 (too late). So 45, and at 45 no choice gives meaningfully more.
    const p = await plan(modelEngine(30, 1000));
    expect(p.recommendedMinutes).toBe(45);
    expect(p.moreTimeHelps).toBe(false);
    expect(p.limits).toEqual(['consolidation']);
  });

  test("the rest of the library's reviews need more daily time, and are named when they hold it back", async () => {
    // 60 other answers a day = 8 minutes. 20 min leaves 12: 38.3 days (too late); 30 leaves 22:
    // 34.5 (near). So 30, not 20.
    const others = { otherAnswers: new Array(365).fill(60) };
    const engine = modelEngine(30, 100);
    expect((await plan(engine, { base: others })).recommendedMinutes).toBe(30);
    // At 15 min (7 free: 44.3 days): unlimited would be 14 days sooner, no other reviews 7.6.
    const p = await plan(engine, { base: others, minutes: 15 });
    expect(p.limits).toEqual(['time', 'workload']);
    expect(p.reviews.otherAnswersToday).toBe(60);
    expect(p.reviews.otherShareToday).toBeCloseTo(8 / 15, 5);
  });
});

describe('poor recall: believed, explained, never hidden behind an invented date', () => {
  test('a reliable record of much more forgetting: no date, recall named, the high memory target offered when it gets there', async () => {
    // Odds 0.36: 0.36³ = 0.047, even unlimited time takes 640 days (not within a year). With
    // the high target, 0.36² = 0.13: 231 days, within a year.
    const p = await plan(modelEngine(30, 100), { base: { recallOdds: 0.36 } });
    expect(p.earliest).toBeNull();
    expect(p.reached).toBeNull();
    expect(p.limits).toContain('recall');
    expect(p.limits).not.toContain('confidence');
    expect(p.typical).toBeNull();
    expect(p.higherRetention?.reached).not.toBeNull();
  });

  test('the high memory target is not offered when it would not get there meaningfully sooner', async () => {
    const p = await plan(modelEngine(30, 100, false), { base: { recallOdds: 0.75 } });
    expect(p.limits).toContain('recall');
    expect(p.higherRetention).toBeNull();
  });

  test('the high memory target is not offered when it is already chosen', async () => {
    const p = await plan(modelEngine(30, 100), { base: { recallOdds: 0.36, retention: 0.95 } });
    expect(p.limits).toContain('recall');
    expect(p.higherRetention).toBeNull();
  });

  test('a short record that never gets there: no date of its own, a usual learner’s plan instead, labelled', async () => {
    const p = await plan(modelEngine(30, 100), {
      base: { recallOdds: 0.36 },
      confidence: 'provisional',
    });
    expect(p.earliest).toBeNull();
    expect(p.reached).toBeNull();
    expect(p.limits).toEqual(['confidence']);
    // Usual memory (odds 1): the plan of the first test.
    expect(p.typical).toEqual({ minutes: 20, reached: { likely: day(35), late: day(36) } });
    expect(p.recommendedMinutes).toBe(20);
    expect(p.minutes).toBe(20);
    expect(p.higherRetention).toBeNull();
  });

  test('a short record that does get there keeps its own (later) date: the forgetting is not explained away', async () => {
    // Odds 0.75 (0.42): unlimited 71.1 days (runs 69–73, likely 71; tolerance 15% = 11). 30 min:
    // 79.0 days (8 later: near); 20 min: 83.0 (12 later: too late). So 30, reached on day 79;
    // a learner with usual memory: 20 min, day 35.
    const p = await plan(modelEngine(30, 100), {
      base: { recallOdds: 0.75 },
      confidence: 'provisional',
    });
    expect(p.recommendedMinutes).toBe(30);
    expect(p.reached?.likely).toBe(day(79));
    expect(p.limits).toContain('confidence');
    expect(p.typical).toEqual({ minutes: 20, reached: { likely: day(35), late: day(36) } });
  });

  test('the same record, reliable: recall named, no typical plan', async () => {
    const p = await plan(modelEngine(30, 100), { base: { recallOdds: 0.75 } });
    expect(p.reached?.likely).toBe(day(79));
    expect(p.limits).toContain('recall');
    expect(p.typical).toBeNull();
  });
});

describe('deadlines only when given', () => {
  test('without a deadline nothing about one is worked out', async () => {
    const engine = modelEngine(30, 100);
    const p = await plan(engine);
    expect(p.deadline).toBeNull();
  });

  test('a day before the earliest date needs more days whatever the time; no fewer words unless asked', async () => {
    const engine = modelEngine(30, 100);
    const p = await plan(engine, { deadline: day(20) });
    expect(p.deadline?.beforeEarliest).toBe(true);
    expect(p.deadline?.estimable && p.deadline.likelihood).toBe('unlikely');
    const kinds = p.deadline?.estimable ? p.deadline.alternatives.map((a) => a.kind) : [];
    expect(kinds).not.toContain('fewerWords');
    expect(kinds).not.toContain('moreMinutes');
  });

  test('a day well after the date: likely, at the recommended time', async () => {
    const p = await plan(modelEngine(30, 100), { deadline: day(60) });
    expect(p.deadline?.beforeEarliest).toBe(false);
    expect(p.deadline?.estimable && p.deadline.likelihood).toBe('likely');
  });

  test('fewer words are looked for only once the learner asks', async () => {
    // 10 min: day 40, after the deadline. Fewer words means simulating fewer new words.
    const fewer = (engine: ReturnType<typeof modelEngine>) =>
      engine.inputs.some((i) => i.goalNotStarted < 100);
    const asked = modelEngine(30, 100);
    await plan(asked, { minutes: 10, deadline: day(36), offerFewerWords: true });
    expect(fewer(asked)).toBe(true);
    const notAsked = modelEngine(30, 100);
    await plan(notAsked, { minutes: 10, deadline: day(36) });
    expect(fewer(notAsked)).toBe(false);
  });
});

describe('cost', () => {
  test('a plan simulates a few short stretches, never a whole year when the date is weeks away', async () => {
    const engine = modelEngine(30, 100);
    await plan(engine);
    // Unlimited time (four months), then 60, 20, 10 and 15 min; the date at 20 comes from the
    // search's own forecast.
    expect(engine.inputs).toHaveLength(5);
    expect(engine.inputs[0].horizon).toBe(120);
    // Each time only as far as it could still be near: the latest unlimited run (day 32) plus
    // the tolerance (5) and the day itself.
    expect(engine.inputs.slice(1).every((i) => i.horizon === 32 + 5 + 1)).toBe(true);
  });

  test('changing the daily time reuses the search: one new simulation at most', async () => {
    const engine = modelEngine(30, 100);
    await plan(engine);
    const before = engine.inputs.length;
    await plan(engine, { minutes: 10 });
    expect(engine.inputs.length - before).toBeLessThanOrEqual(1);
  });

  test('causes are looked for only when there are any: no other reviews and usual memory add nothing', async () => {
    const engine = modelEngine(30, 100);
    await plan(engine, { minutes: 10 });
    expect(engine.inputs.some((i) => i.recallOdds === 1 && i !== engine.inputs[0])).toBe(false);
    expect(engine.inputs.some((i) => i.otherAnswers.length === 0)).toBe(false);
  });
});

test('a forecast is near itself, also when some of its runs never get there', async () => {
  // Runs reach 90% on days 36–40; with 39 days simulated, those on 39 and 40 (12 of 32) don't.
  const forecast = modelForecast(baseInput({ minutesPerDay: null, horizon: 39 }), 38, 0);
  expect(forecast.runs.filter((r) => r.reached[0] === null)).toHaveLength(12);
  expect(isNear(forecast, forecast, 0.9)).toBe(true);
});

describe('with the real engine', () => {
  /** Run by run, how many days later `plan` reaches 90% than `reference` (80% of runs). */
  function pairedDelay(planned: MemorizationForecast, reference: MemorizationForecast) {
    const k = TARGETS.indexOf(0.9);
    const delays = planned.runs
      .map((run, r) => {
        const theirs = reference.runs[r].reached[k];
        const mine = run.reached[k];
        if (theirs === null) return 0;
        return mine === null ? Infinity : Math.max(0, mine - theirs);
      })
      .sort((a, b) => a - b);
    return delays[Math.ceil(0.8 * delays.length) - 1];
  }

  test('100 new words: the recommendation is within the near share of unlimited time, one choice less is not', async () => {
    const cache = createForecastCache();
    const p = await planMemorization(
      { base: baseInput(), target: 0.9, minutes: null, confidence: 'personal' },
      (i) => cache.forecast(i),
    );
    const at = (minutesPerDay: number | null) =>
      forecastMemorization(baseInput({ minutesPerDay, horizon: 90 }));
    const unlimited = at(null);
    const period = Math.round(
      (new Date(`${p.earliest!.likely}T12:00`).getTime() - new Date(`${today}T12:00`).getTime()) /
        86_400_000,
    );
    const tolerance = Math.max(1, Math.round(NEAR_SHARE * period));
    expect(pairedDelay(at(p.recommendedMinutes), unlimited)).toBeLessThanOrEqual(tolerance);
    const less = PLAN_MINUTES[PLAN_MINUTES.indexOf(p.recommendedMinutes) - 1];
    if (less !== undefined) expect(pairedDelay(at(less), unlimited)).toBeGreaterThan(tolerance);
    expect(p.reached).not.toBeNull();
  });

  test('a short record of almost all "Again": no date of its own, a usual learner’s plan with a date', async () => {
    const cache = createForecastCache();
    const p = await planMemorization(
      {
        base: baseInput({ recallOdds: 0.36 }),
        target: 0.9,
        minutes: null,
        confidence: 'provisional',
      },
      (i) => cache.forecast(i),
    );
    expect(p.reached).toBeNull();
    expect(p.earliest).toBeNull();
    expect(p.limits).toEqual(['confidence']);
    expect(p.typical?.reached).not.toBeNull();
    expect(p.minutes).toBe(p.typical?.minutes);
  });
});
