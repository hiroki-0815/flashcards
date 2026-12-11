// What the screens show about memorizing a goal (M3). Expectations come from the M3 requirements
// (docs/development-plan.md): the memorization period first, the target as a percentage and a
// number of words, the deadline judged with its reason and alternatives, more uncertainty said
// plainly for new learners and higher targets, and nothing the engine did not estimate.
import type { DeadlineCheck } from './deadline';
import { addDays, toDayKey } from './goalPlan';
import type { Calibration, MemorizationForecast, Target } from './memorization';
import type { MemorizationPlan, Milestones } from './memorizationPlan';
import { allWordOutlook, buildOutlook, wordsForTarget } from './memorizationOutlook';

const TODAY = toDayKey(new Date(2026, 11, 7, 8, 0));

/**
 * A forecast whose run `r` reaches every target on `reachedOn(r)` (null: never), starts every
 * word on `startedOn(r)`, and spends `minutes` a day.
 */
function forecast(
  reachedOn: (run: number) => number | null,
  opts: {
    runs?: number;
    horizon?: number;
    totalWords?: number;
    sampled?: boolean;
    startedOn?: (run: number) => number | null;
    minutes?: (day: number) => number;
  } = {},
): MemorizationForecast {
  const runs = opts.runs ?? 10;
  const horizon = opts.horizon ?? 365;
  return {
    today: TODAY,
    horizon,
    totalWords: opts.totalWords ?? 100,
    sampled: opts.sampled ?? false,
    runs: Array.from({ length: runs }, (_, r) => {
      const day = reachedOn(r);
      return {
        coverage: Float32Array.from({ length: horizon }, (_, i) =>
          day !== null && i >= day ? 1 : 0.5,
        ),
        reached: [day, day, day],
        allStarted: opts.startedOn ? opts.startedOn(r) : 0,
        allMemorizedOnce: null,
        completed: null,
        words: [],
        minutes: Float32Array.from({ length: horizon }, (_, i) => opts.minutes?.(i) ?? 5),
        newWords: new Float32Array(horizon),
      };
    }),
  };
}

const outlookOf = (
  f: MemorizationForecast,
  over: {
    target?: Target;
    check?: DeadlineCheck | null;
    confidence?: Calibration['confidence'];
  } = {},
) =>
  buildOutlook({
    forecast: f,
    check: over.check ?? null,
    target: over.target ?? 0.9,
    confidence: over.confidence ?? 'personal',
  });

describe('the target as a number of words', () => {
  test.each([
    [0.9, 100, 90],
    [0.9, 47, 43], // 42.3 words is not 90%: one more is needed
    [0.95, 20, 19],
    [1, 13, 13],
    [0.9, 1, 1],
    [0.9, 10, 9], // exactly 90%: no extra word from rounding error
    [0.95, 100, 95],
  ] as const)('%p of %p words means %p words', (target, total, words) => {
    expect(wordsForTarget(target, total)).toBe(words);
  });

  test('the outlook carries the target, the total and the words it means', () => {
    const outlook = outlookOf(
      forecast(() => 30, { totalWords: 47 }),
      { target: 0.95 },
    );
    expect(outlook).toMatchObject({ target: 0.95, totalWords: 47, targetWords: 45 });
  });
});

describe('the memorization period', () => {
  test('likely on the median run, possibly as late as the slower runs', () => {
    // Runs reach it on days 20, 21, … 29: half by day 24, eight in ten by day 27.
    const outlook = outlookOf(forecast((r) => 20 + r));
    expect(outlook.period).toEqual({
      kind: 'range',
      likely: addDays(TODAY, 24),
      late: addDays(TODAY, 27),
    });
  });

  test('already at the target today: reached, no date', () => {
    expect(outlookOf(forecast(() => 0)).period).toEqual({ kind: 'reached' });
  });

  test('most runs reached it today but some only later: a range, not "reached"', () => {
    const outlook = outlookOf(forecast((r) => (r < 7 ? 0 : 40)));
    expect(outlook.period).toEqual({ kind: 'range', likely: TODAY, late: addDays(TODAY, 40) });
  });

  test('not within the year when most runs never get there', () => {
    expect(outlookOf(forecast((r) => (r < 4 ? 100 : null))).period).toEqual({
      kind: 'notWithinYear',
    });
  });

  test('likely within the year but slower runs not: the late date is open, not invented', () => {
    const outlook = outlookOf(forecast((r) => (r < 6 ? 100 : null)));
    expect(outlook.period).toEqual({ kind: 'range', likely: addDays(TODAY, 100), late: null });
  });

  test('every word of a goal too large to simulate word by word: no date at all', () => {
    // The sample reaches 100% on day 30, but the hardest of the real words may take far longer.
    const outlook = outlookOf(
      forecast(() => 30, { sampled: true, totalWords: 1000 }),
      {
        target: 1,
      },
    );
    expect(outlook.period).toEqual({ kind: 'cannotEstimate' });
    expect(outlook.maintenanceMinutes).toBeNull();
  });

  test('90% of a sampled goal still gets its date', () => {
    const outlook = outlookOf(forecast(() => 30, { sampled: true, totalWords: 1000 }));
    expect(outlook.period).toMatchObject({ kind: 'range', likely: addDays(TODAY, 30) });
  });
});

describe('secondary: first learning and keeping the words', () => {
  test('when every word is first studied comes from the forecast', () => {
    const outlook = outlookOf(forecast(() => 50, { startedOn: (r) => 10 + r }));
    expect(outlook.firstLearning).toEqual({
      likely: addDays(TODAY, 14),
      late: addDays(TODAY, 17),
    });
  });

  test('every word not yet started within the horizon: no first-learning date', () => {
    expect(outlookOf(forecast(() => null, { startedOn: () => null })).firstLearning).toBeNull();
  });

  test('maintenance: the average daily minutes over four weeks after the likely day, rounded', () => {
    // Likely on day 30; days 31–58 alternate 4 and 7 minutes: 5.5, rounds to 6.
    const outlook = outlookOf(
      forecast(() => 30, { minutes: (d) => (d <= 30 ? 20 : d % 2 ? 4 : 7) }),
    );
    expect(outlook.maintenanceMinutes).toBe(6);
  });

  test('maintenance is never shown as 0 minutes: reviews still take some time', () => {
    const outlook = outlookOf(forecast(() => 30, { minutes: (d) => (d <= 30 ? 10 : 0.2) }));
    expect(outlook.maintenanceMinutes).toBe(1);
  });

  test('no maintenance figure without a date to start from', () => {
    expect(outlookOf(forecast(() => null)).maintenanceMinutes).toBeNull();
  });

  test('no maintenance figure when four weeks after the likely day are beyond the forecast', () => {
    expect(outlookOf(forecast(() => 350)).maintenanceMinutes).toBeNull();
  });
});

describe('saying how certain it is', () => {
  test('a settled learner, 90%, a narrow range: no caveat', () => {
    expect(outlookOf(forecast((r) => 30 + r)).notes).toEqual([]);
  });

  test('a provisional forecast (too little history of their own) says it gets more accurate', () => {
    const notes = outlookOf(
      forecast((r) => 30 + r),
      { confidence: 'provisional' },
    ).notes;
    expect(notes).toContain('newLearner');
  });

  test('a personal forecast has no such note', () => {
    const notes = outlookOf(
      forecast((r) => 30 + r),
      { confidence: 'personal' },
    ).notes;
    expect(notes).not.toContain('newLearner');
  });

  test.each([0.95, 1] as const)('a %p target warns the last words take longer', (target) => {
    expect(
      outlookOf(
        forecast((r) => 30 + r),
        { target },
      ).notes,
    ).toContain('highTarget');
  });

  test('90% gives no high-target warning', () => {
    expect(outlookOf(forecast((r) => 30 + r)).notes).not.toContain('highTarget');
  });

  test('a range much wider than the time to the likely day is called out', () => {
    // Likely day 30, late day 60: 30 days apart, more than two weeks and half of 30.
    const outlook = outlookOf(forecast((r) => (r < 5 ? 30 : 60)));
    expect(outlook.period).toMatchObject({ late: addDays(TODAY, 60) });
    expect(outlook.notes).toContain('wideRange');
  });

  test('two weeks apart is not wide, however soon the likely day', () => {
    const outlook = outlookOf(forecast((r) => (r < 5 ? 5 : 19)));
    expect(outlook.notes).not.toContain('wideRange');
  });

  test('a long way off, a few weeks of spread is not wide', () => {
    // Likely day 200, late day 230: 30 days is under half of 200.
    const outlook = outlookOf(forecast((r) => (r < 5 ? 200 : 230)));
    expect(outlook.notes).not.toContain('wideRange');
  });

  test('an open late date (maybe not within the year) is wide', () => {
    expect(outlookOf(forecast((r) => (r < 6 ? 100 : null))).notes).toContain('wideRange');
  });

  test('no range, no range warning', () => {
    expect(outlookOf(forecast(() => 0)).notes).not.toContain('wideRange');
    expect(outlookOf(forecast(() => null)).notes).not.toContain('wideRange');
  });
});

describe('the deadline', () => {
  const deadline = addDays(TODAY, 40);

  test('no deadline: nothing about one', () => {
    expect(outlookOf(forecast(() => 30)).deadline).toBeNull();
  });

  test('the check is passed on as it is: likelihood, reason, realistic words, alternatives', () => {
    const check: DeadlineCheck = {
      estimable: true,
      deadline,
      target: 0.9,
      newWords: { kind: 'ownPace' },
      forecast: forecast(() => 60),
      chance: 0.2,
      reachedChance: 0.3,
      likelihood: 'unlikely',
      reason: 'consolidation',
      realistic: { coverage: 0.7, words: 70 },
      firstLearning: null,
      alternatives: [
        { kind: 'laterDay', day: addDays(TODAY, 60), chance: 0.85 },
        { kind: 'fewerWords', words: 60, chance: 0.82 },
      ],
    };
    expect(
      outlookOf(
        forecast(() => 60),
        { check },
      ).deadline,
    ).toEqual({
      day: deadline,
      estimable: true,
      likelihood: 'unlikely',
      reason: 'consolidation',
      realisticWords: 70,
      alternatives: check.alternatives,
    });
  });

  test('a deadline the engine cannot judge says so, with no likelihood made up', () => {
    const check: DeadlineCheck = { estimable: false, deadline, target: 1 };
    expect(
      outlookOf(
        forecast(() => 30),
        { check, target: 1 },
      ).deadline,
    ).toEqual({
      day: deadline,
      estimable: false,
    });
  });
});

describe('all-word goals with no date for every word (2026-12-11)', () => {
  // Too little history to rely on is not a reliable "unlikely within a year": said apart.
  const none: Milestones = {
    firstLearning: null,
    held90: { likely: addDays(TODAY, 200), late: null },
    held95: null,
    all: null,
  };
  const pace = { minutes: 10, milestones: none };
  const plan = (efficient: boolean) =>
    ({
      target: 1,
      totalWords: 100,
      minutes: 10,
      deadline: null,
      allWords: { basis: 'own', efficient: efficient ? pace : null, chosen: pace, faster: null },
    }) as unknown as MemorizationPlan; // only the fields allWordOutlook reads

  test('a provisional record: unsure, not time-limited', () => {
    expect(allWordOutlook(plan(true), 'provisional', TODAY).allWords).toMatchObject({
      unsure: true,
      timeLimited: false,
    });
  });
  test('a reliable record: not unsure; the daily time is the limit when another time has a date', () => {
    expect(allWordOutlook(plan(true), 'personal', TODAY).allWords).toMatchObject({
      unsure: false,
      timeLimited: true,
    });
    expect(allWordOutlook(plan(false), 'personal', TODAY).allWords).toMatchObject({
      unsure: false,
      timeLimited: false,
    });
  });
});
