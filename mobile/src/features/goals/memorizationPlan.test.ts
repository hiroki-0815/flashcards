// The planning result (P2). Requirements (docs/development-plan.md, P2; the approval of
// 2026-12-08): the recommended daily time is the smallest choice that gets nearly the outcome
// of unlimited time (compared run by run, within a share of the memorization period); more time
// is offered only when it meaningfully helps; what holds the plan back is found by removing
// each cause in turn (time, other reviews, the learner's own memory, a too-short record) and
// "memories need time" when nothing else does, worked out only when asked; a short record that looks hopeless gives no date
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
  reachedRange,
  TARGETS,
  type MemorizationForecast,
  type MemorizationInput,
} from './memorization';
import {
  explainPlan,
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
  dayMinutes = 0,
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
      allMemorizedOnce: null,
      completed: null,
      words: [],
      minutes: new Float32Array(input.horizon).fill(dayMinutes),
      newWords: new Float32Array(input.horizon),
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
function modelEngine(
  consolidation: number,
  work: number,
  { highTargetHelps = true, dayMinutes = 0 } = {},
) {
  const inputs: MemorizationInput[] = [];
  const cache = createForecastCache(async (input) => {
    inputs.push(input);
    return modelForecast(input, consolidation, work, highTargetHelps, dayMinutes);
  });
  return { simulate: (i: MemorizationInput) => cache.forecast(i), inputs };
}

type Over = Partial<Omit<PlanInput, 'base'>> & { base?: Partial<MemorizationInput> };
const planInput = (over: Over): PlanInput => ({
  target: 0.9,
  minutes: null,
  confidence: 'personal',
  ...over,
  base: baseInput(over.base),
});
const plan = (engine: ReturnType<typeof modelEngine>, over: Over = {}) =>
  planMemorization(planInput(over), engine.simulate);
const explain = (engine: ReturnType<typeof modelEngine>, over: Over = {}) =>
  explainPlan(planInput(over), engine.simulate);

const day = (n: number) => addDays(today, n);

// Most cases: 120 "work". Unlimited: 30 days (runs 28–32: likely 30, late 31). The longest
// session (60 min): 32 days (runs 30–34, likely 32): tolerance 15% of 32 = 5 days.
describe('the recommended daily time (diminishing returns)', () => {
  test('the smallest choice whose date is within the near share of the longest session', async () => {
    // 20 min: 36 days (4 later than 60 min: near); 15 min: 38 (6 later: too late). So 20.
    expect(NEAR_SHARE).toBe(0.15);
    const engine = modelEngine(30, 120);
    const p = await plan(engine);
    expect(p.recommendation).toBe('efficient');
    expect(p.earliest).toEqual({ likely: day(30), late: day(31) });
    expect(p.recommendedMinutes).toBe(20);
    expect(p.minutes).toBe(20);
    expect(p.reached?.likely).toBe(day(36));
    expect(p.moreTimeHelps).toBe(false);
    expect((await explain(engine)).limits).toEqual(['consolidation']);
  });

  test('more time is not recommended when memories need the time anyway', async () => {
    // Little work: even 5 min is 30 + 2 days. The shortest choice, and an hour gains nothing.
    const engine = modelEngine(30, 10);
    expect((await plan(engine)).recommendedMinutes).toBe(PLAN_MINUTES[0]);
    const hour = await plan(engine, { minutes: 60 });
    expect(hour.moreTimeHelps).toBe(false);
    expect((await explain(engine, { minutes: 60 })).limits).toEqual(['consolidation']);
  });

  test("the learner's smaller time: a later date, and more time is said to help", async () => {
    // 10 min: 30 + 12 = 42 days (10 later than 60 min).
    const engine = modelEngine(30, 120);
    const p = await plan(engine, { minutes: 10 });
    expect(p.minutes).toBe(10);
    expect(p.recommendedMinutes).toBe(20);
    expect(p.reached?.likely).toBe(day(42));
    expect(p.moreTimeHelps).toBe(true);
    expect((await explain(engine, { minutes: 10 })).limits).toEqual(['time']);
  });

  test('compared with the longest session, not unlimited time: an hour far from unlimited still gives an efficient time', async () => {
    // Much work: 60 min = 30 + 16.7 = 46.7 days (17 later than unlimited); 45 min = 52.2 (5
    // later than 60 min, within 15% of 47 = 7); 30 min = 63.3 (too late). So 45, and at 45 no
    // session gives meaningfully more.
    const p = await plan(modelEngine(30, 1000));
    expect(p.recommendation).toBe('efficient');
    expect(p.recommendedMinutes).toBe(45);
    expect(p.moreTimeHelps).toBe(false);
  });

  test("the rest of the library's reviews need more daily time, and are named when they hold it back", async () => {
    // 60 other answers a day = 8 minutes. 60 min leaves 52: 32.3 days. 30 min leaves 22: 35.5
    // (3 later: near); 20 min leaves 12: 40 (8 later). So 30, not 20.
    const others = { otherAnswers: new Array(365).fill(60) };
    const engine = modelEngine(30, 120);
    expect((await plan(engine, { base: others })).recommendedMinutes).toBe(30);
    // At 15 min (7 free: 47.1 days): 60 min is 15 days sooner, no other reviews 9.
    const p = await plan(engine, { base: others, minutes: 15 });
    expect((await explain(engine, { base: others, minutes: 15 })).limits).toEqual([
      'time',
      'workload',
    ]);
    expect(p.reviews.otherAnswersToday).toBe(60);
    expect(p.reviews.otherShareToday).toBeCloseTo(8 / 15, 5);
  });
});

describe('poor recall: believed, explained, never hidden behind an invented date', () => {
  test('when no session gets there: a routine sized on a typical day, not an efficient time', async () => {
    // Odds 0.36: 0.36³ = 0.047, even unlimited time takes 640 days (not within a year). A day
    // takes 12 minutes: the routine is the next choice up, 15.
    const engine = modelEngine(30, 120, { dayMinutes: 12 });
    const p = await plan(engine, { base: { recallOdds: 0.36 } });
    expect(p.recommendation).toBe('routine');
    expect(p.recommendedMinutes).toBe(15);
    expect(p.earliest).toBeNull();
    expect(p.reached).toBeNull();
    expect(p.moreTimeHelps).toBe(false);
    // With no date even with unlimited time, no session is simulated to look for one.
    expect(engine.inputs.some((i) => i.minutesPerDay === 60)).toBe(false);
  });

  test('when an hour is not enough but more time would be: a routine, and more time is said to help', async () => {
    // 400 other answers a day take 53.3 of the 60 minutes: 60 min leaves 6.7, and much work
    // takes 30 + 3000 / 6.7 = 480 days (not within a year); unlimited time takes 30.
    const engine = modelEngine(30, 3000, { dayMinutes: 50 });
    const p = await plan(engine, { base: { otherAnswers: new Array(365).fill(400) } });
    expect(p.recommendation).toBe('routine');
    expect(p.recommendedMinutes).toBe(60);
    expect(p.earliest?.likely).toBe(day(30));
    expect(p.reached).toBeNull();
    expect(p.moreTimeHelps).toBe(true);
  });

  test('a reliable record of much more forgetting: recall named, 95% desired recall offered when it gets there', async () => {
    // With 95% desired recall, 0.36² = 0.13: 60 min takes 247 days, within a year.
    const engine = modelEngine(30, 120);
    const e = await explain(engine, { base: { recallOdds: 0.36 } });
    expect(e.limits).toContain('recall');
    expect(e.limits).not.toContain('confidence');
    expect(e.typical).toBeNull();
    expect(e.reviewSooner?.reached).not.toBeNull();
  });

  test('95% desired recall is not offered when it would not get there meaningfully sooner', async () => {
    const e = await explain(modelEngine(30, 120, { highTargetHelps: false }), {
      base: { recallOdds: 0.75 },
    });
    expect(e.limits).toContain('recall');
    expect(e.reviewSooner).toBeNull();
  });

  test('95% desired recall is not offered when it is already chosen', async () => {
    const e = await explain(modelEngine(30, 120), {
      base: { recallOdds: 0.36, retention: 0.95 },
    });
    expect(e.limits).toContain('recall');
    expect(e.reviewSooner).toBeNull();
  });

  test('a short record that never gets there: no date of its own, a usual learner’s plan instead, labelled', async () => {
    const engine = modelEngine(30, 120);
    const over = { base: { recallOdds: 0.36 }, confidence: 'provisional' as const };
    const p = await plan(engine, over);
    expect(p.recommendation).toBe('usualLearner');
    expect(p.earliest).toBeNull();
    expect(p.reached).toBeNull();
    // Usual memory (odds 1): the plan of the first test.
    expect(p.typical).toEqual({ minutes: 20, reached: { likely: day(36), late: day(37) } });
    expect(p.recommendedMinutes).toBe(20);
    expect(p.minutes).toBe(20);
    const before = engine.inputs.length;
    expect(await explain(engine, over)).toEqual({
      limits: ['confidence'],
      typical: p.typical,
      reviewSooner: null,
    });
    // Nothing more to work out: the plan already is the explanation.
    expect(engine.inputs.length).toBe(before);
  });

  test('a short record that does get there keeps its own (later) date: the forgetting is not explained away', async () => {
    // Odds 0.75 (0.42): 60 min 75.9 days (runs 74–78, likely 76; tolerance 11). 20 min: 85.3
    // (9 later: near); 15 min: 90.1 (14 later). So 20, reached on day 85; a learner with usual
    // memory: 20 min, day 36.
    const engine = modelEngine(30, 120);
    const over = { base: { recallOdds: 0.75 }, confidence: 'provisional' as const };
    const p = await plan(engine, over);
    expect(p.recommendation).toBe('efficient');
    expect(p.recommendedMinutes).toBe(20);
    expect(p.reached?.likely).toBe(day(85));
    const e = await explain(engine, over);
    expect(e.limits).toContain('confidence');
    expect(e.typical).toEqual({ minutes: 20, reached: { likely: day(36), late: day(37) } });
  });

  test('the same record, reliable: recall named, no typical plan', async () => {
    const engine = modelEngine(30, 120);
    const p = await plan(engine, { base: { recallOdds: 0.75 } });
    expect(p.reached?.likely).toBe(day(85));
    const e = await explain(engine, { base: { recallOdds: 0.75 } });
    expect(e.limits).toContain('recall');
    expect(e.typical).toBeNull();
  });
});

describe('deadlines only when given', () => {
  test('without a deadline nothing about one is worked out', async () => {
    expect((await plan(modelEngine(30, 120))).deadline).toBeNull();
  });

  test('a day before the earliest date needs more days whatever the time; no fewer words unless asked', async () => {
    const p = await plan(modelEngine(30, 120), { deadline: day(20) });
    expect(p.deadline?.beforeEarliest).toBe(true);
    expect(p.deadline?.estimable && p.deadline.likelihood).toBe('unlikely');
    const kinds = p.deadline?.estimable ? p.deadline.alternatives.map((a) => a.kind) : [];
    expect(kinds).not.toContain('fewerWords');
    expect(kinds).not.toContain('moreMinutes');
  });

  test('a day well after the date: likely, at the recommended time', async () => {
    const p = await plan(modelEngine(30, 120), { deadline: day(60) });
    expect(p.deadline?.beforeEarliest).toBe(false);
    expect(p.deadline?.estimable && p.deadline.likelihood).toBe('likely');
  });

  test('fewer words are looked for only once the learner asks', async () => {
    // 10 min: day 42, after the deadline. Fewer words means simulating fewer new words.
    const fewer = (engine: ReturnType<typeof modelEngine>) =>
      engine.inputs.some((i) => i.goalNotStarted < 100);
    const asked = modelEngine(30, 120);
    await plan(asked, { minutes: 10, deadline: day(36), offerFewerWords: true });
    expect(fewer(asked)).toBe(true);
    const notAsked = modelEngine(30, 120);
    await plan(notAsked, { minutes: 10, deadline: day(36) });
    expect(fewer(notAsked)).toBe(false);
  });
});

describe('cost', () => {
  test('a plan simulates a few short stretches, never a whole year when the date is weeks away', async () => {
    const engine = modelEngine(30, 120);
    await plan(engine);
    // Unlimited time and 60 min (four months each), then 20, 10 and 15 min; the date at 20
    // comes from the search's own forecast.
    expect(engine.inputs.map((i) => [i.minutesPerDay, i.horizon])).toEqual([
      [null, 120],
      [60, 120],
      // Only as far as they could still be near: the latest 60-min run (day 34) plus the
      // tolerance (5) and the day itself.
      [20, 40],
      [10, 40],
      [15, 40],
    ]);
  });

  test('changing the daily time reuses the search: one new simulation at most', async () => {
    const engine = modelEngine(30, 120);
    await plan(engine);
    const before = engine.inputs.length;
    await plan(engine, { minutes: 10 });
    expect(engine.inputs.length - before).toBeLessThanOrEqual(1);
  });

  test('the explanation comes after the plan and reuses it: nothing new when time is the only cause', async () => {
    const engine = modelEngine(30, 120);
    await plan(engine, { minutes: 10 });
    const before = engine.inputs.length;
    await explain(engine, { minutes: 10 });
    expect(engine.inputs.length).toBe(before);
  });

  test('a plan alone looks for no causes; second opinions only in the explanation', async () => {
    const engine = modelEngine(30, 120);
    await plan(engine, { base: { recallOdds: 0.36 } });
    expect(engine.inputs.some((i) => i.retention === 0.95)).toBe(false);
    expect(engine.inputs.some((i) => i.recallOdds === 1)).toBe(false);
    await explain(engine, { base: { recallOdds: 0.36 } });
    expect(engine.inputs.some((i) => i.retention === 0.95)).toBe(true);
  });

  test('causes are looked for only when there are any: no other reviews and usual memory add nothing', async () => {
    const engine = modelEngine(30, 120);
    await explain(engine, { minutes: 10 });
    expect(engine.inputs.some((i) => i.recallOdds === 1)).toBe(false);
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

  test('100 new words: the recommendation is within the near share of the longest session, one choice less is not', async () => {
    const cache = createForecastCache();
    const p = await planMemorization(
      { base: baseInput(), target: 0.9, minutes: null, confidence: 'personal' },
      (i) => cache.forecast(i),
    );
    const at = (minutesPerDay: number | null) =>
      forecastMemorization(baseInput({ minutesPerDay, horizon: 90 }));
    const longest = at(60);
    const likely = reachedRange(longest, 0.9)!.likely;
    const period = Math.round(
      (new Date(`${likely}T12:00`).getTime() - new Date(`${today}T12:00`).getTime()) / 86_400_000,
    );
    const tolerance = Math.max(1, Math.round(NEAR_SHARE * period));
    expect(pairedDelay(at(p.recommendedMinutes), longest)).toBeLessThanOrEqual(tolerance);
    const less = PLAN_MINUTES[PLAN_MINUTES.indexOf(p.recommendedMinutes) - 1];
    if (less !== undefined) expect(pairedDelay(at(less), longest)).toBeGreaterThan(tolerance);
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
    expect(p.recommendation).toBe('usualLearner');
    expect(p.reached).toBeNull();
    expect(p.earliest).toBeNull();
    expect(p.typical?.reached).not.toBeNull();
    expect(p.minutes).toBe(p.typical?.minutes);
  });
});
