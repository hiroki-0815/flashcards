// Validation of the deck model (P4b) against simulations of every word. Runs only on request:
//   VALIDATE=1 VALIDATE_OUT=/path/results.jsonl pnpm jest src/features/goals/deckForecast.validation
// Optional: VALIDATE_ONLY=<scenario name substring>. Each scenario writes one JSON line: the
// reference (every word simulated), the model (the default sample + deckForecast), the sample
// read the old way, and a second reference seed (how much the reference itself moves).
import { appendFileSync, readFileSync } from 'node:fs';

import { review, type Progress } from '@/features/study/scheduler';
import { isMemoryEstablished } from '@/features/study/memory';

import { AllWordsPlanner } from './allWordsPlan';
import { chanceAtLeast, dayAt, deckForecast, heldAt, heldFrom, reachedAt } from './deckForecast';
import {
  COMPLETION_HELD,
  DEFAULT_MAX_WORDS,
  forecastMemorization,
  type MemorizationForecast,
  type MemorizationInput,
  setSimulationFsrs,
} from './memorization';

const run = process.env.VALIDATE ? test : test.skip;
const NOW = new Date(2026, 11, 9, 8, 0);
const DAY = 86_400_000;
const HORIZON = 730;
const PACE = { secondsPerAnswer: 8, answersPerNewCard: 3 };

/** A word studied before today: `n` answers, every fifth forgotten, the last `ago` days ago. */
function studied(n: number, ago: number): Progress {
  let at = new Date(NOW.getTime() - (ago + 90) * DAY);
  let p: Progress = {
    due: at,
    stability: 0,
    difficulty: 0,
    scheduledDays: 0,
    learningSteps: 0,
    reps: 0,
    lapses: 0,
    state: 0,
    lastReview: null,
  };
  for (let k = 0; k < n; k++) {
    p = review(p, k % 5 === 4 ? 'again' : 'good', at).progress;
    at = p.due;
    if (at.getTime() > NOW.getTime() - ago * DAY) break;
  }
  return p;
}

type Profile = 'new' | 'steady' | 'forgetful' | 'strong' | 'busy';
type Scenario = { name: string; words: number; minutes: number; profile: Profile };

const REF_RUNS = Number(process.env.REF_RUNS ?? 128);

function inputFor(s: Scenario, maxWords: number, seed: number, runs = 32): MemorizationInput {
  // steady: 40% of the words studied before (mixed records); busy: the rest of the library
  // needs 120 answers a day (16 min at 8 s); forgetful/strong: recall odds 0.5 / 1.5.
  const startedCount =
    s.profile === 'steady' || s.profile === 'busy' ? Math.round(s.words * 0.4) : 0;
  const goalStarted = Array.from({ length: startedCount }, (_, k) => studied(2 + (k % 7), k % 25));
  return {
    now: NOW,
    goalStarted,
    goalStartedMemorizedOnce: goalStarted.map((p) => isMemoryEstablished(p, NOW)),
    goalNotStarted: s.words - startedCount,
    otherAnswers: new Array(HORIZON + 30).fill(s.profile === 'busy' ? 120 : 0),
    otherOverdue: 0,
    answeredToday: 0,
    minutesPerDay: s.minutes,
    pace: PACE,
    retention: 0.9,
    newWords: { kind: 'ownPace' },
    horizon: HORIZON,
    runs,
    seed,
    maxWords,
    recallOdds: s.profile === 'forgetful' ? 0.5 : s.profile === 'strong' ? 1.5 : 1,
  };
}

/** Quantile over runs as the app reads them (null: not reached, sorted last). */
function q(values: (number | null)[], share: number): number | null {
  const sorted = values.map((v) => v ?? Infinity).sort((a, b) => a - b);
  const v = sorted[Math.ceil(share * sorted.length) - 1];
  return Number.isFinite(v) ? v : null;
}

function fromRuns(f: MemorizationForecast) {
  const at = (k: number) => [
    q(
      f.runs.map((r) => r.reached[k]),
      0.5,
    ),
    q(
      f.runs.map((r) => r.reached[k]),
      0.8,
    ),
  ];
  const held = (target: number) => {
    const days = f.runs.map((r) => heldFrom(r.coverage, target));
    return [q(days, 0.5), q(days, 0.8)];
  };
  return {
    r90: at(0),
    r95: at(1),
    h90: held(0.9),
    h95: held(0.95),
    completed: [
      q(
        f.runs.map((r) => r.completed),
        0.5,
      ),
      q(
        f.runs.map((r) => r.completed),
        0.8,
      ),
    ],
  };
}

/** Chances at deadlines: completion by the day, and 95% held on the day. */
function referenceChances(f: MemorizationForecast, days: number[]) {
  return days.map((d) => ({
    day: d,
    completed:
      f.runs.filter((r) => r.completed !== null && r.completed <= d).length / f.runs.length,
    held95: f.runs.filter((r) => r.coverage[d] >= COMPLETION_HELD - 1e-6).length / f.runs.length,
  }));
}

const SCENARIOS: Scenario[] = [
  ...[300, 600, 1210, 2000].flatMap((words) =>
    [15, 30, 60].map((minutes) => ({
      name: `new ${words} ${minutes}m`,
      words,
      minutes,
      profile: 'new' as const,
    })),
  ),
  ...(['steady', 'forgetful', 'strong', 'busy'] as const).flatMap((profile) =>
    [
      [600, 30],
      [1210, 15],
      [1210, 30],
      [1210, 60],
    ].map(([words, minutes]) => ({
      name: `${profile} ${words} ${minutes}m`,
      words,
      minutes,
      profile,
    })),
  ),
];

(process.env.VALIDATE_REC ||
  process.env.VALIDATE_PREC ||
  process.env.VALIDATE_TAIL ||
  process.env.VALIDATE_RECMODEL ||
  process.env.VALIDATE_TIME ||
  process.env.VALIDATE_ADAPT
  ? test.skip
  : run)(
  'deck model vs every word simulated',
  () => {
    const out = process.env.VALIDATE_OUT!;
    const only = process.env.VALIDATE_ONLY;
    for (const s of SCENARIOS.filter((x) => !only || x.name.includes(only))) {
      let t = performance.now();
      const full = forecastMemorization(inputFor(s, s.words, 1, REF_RUNS));
      const fullMs = ((performance.now() - t) * 32) / REF_RUNS; // as one 32-run forecast
      // A 32-run reference's own spread: the reference split in parts of 32 runs.
      const parts = Array.from({ length: Math.floor(REF_RUNS / 32) }, (_, k) =>
        fromRuns({ ...full, runs: full.runs.slice(k * 32, k * 32 + 32) }),
      );
      t = performance.now();
      const sampled = forecastMemorization(inputFor(s, DEFAULT_MAX_WORDS, 1));
      const sampleMs = performance.now() - t;
      t = performance.now();
      const deck = deckForecast(sampled);
      const modelMs = performance.now() - t;
      const deck2 = deckForecast(forecastMemorization(inputFor(s, DEFAULT_MAX_WORDS, 2)));

      const ref = fromRuns(full);
      const c = ref.completed;
      const deadlines = [
        ...(c[0] !== null ? [Math.max(0, c[0] - 30), c[0]] : []),
        ...(c[1] !== null ? [c[1], Math.min(HORIZON - 1, c[1] + 30)] : []),
      ];
      const line = {
        ...s,
        reference: ref,
        referenceParts: parts,
        old: fromRuns(sampled),
        model: {
          r90: [reachedAt(deck, 0.9, 0.5), reachedAt(deck, 0.9, 0.8)],
          r95: [reachedAt(deck, 0.95, 0.5), reachedAt(deck, 0.95, 0.8)],
          h90: [heldAt(deck, 0.9, 0.5), heldAt(deck, 0.9, 0.8)],
          h95: [heldAt(deck, 0.95, 0.5), heldAt(deck, 0.95, 0.8)],
          completed: [dayAt(deck.completed, 0.5), dayAt(deck.completed, 0.8)],
          tailEstimable: deck.tailEstimable,
        },
        model2: {
          r95: [reachedAt(deck2, 0.95, 0.5), reachedAt(deck2, 0.95, 0.8)],
          h90: [heldAt(deck2, 0.9, 0.5), heldAt(deck2, 0.9, 0.8)],
          h95: [heldAt(deck2, 0.95, 0.5), heldAt(deck2, 0.95, 0.8)],
          completed: [dayAt(deck2.completed, 0.5), dayAt(deck2.completed, 0.8)],
        },
        chances: {
          reference: referenceChances(full, deadlines),
          model: deadlines.map((d) => ({
            day: d,
            completed: deck.completed[d],
            held95: chanceAtLeast(deck, d, COMPLETION_HELD),
          })),
        },
        ms: { full: Math.round(fullMs), sample: Math.round(sampleMs), model: Math.round(modelMs) },
      };
      appendFileSync(out, JSON.stringify(line) + '\n');
    }
  },
  24 * 3_600_000,
);

/**
 * Recommended daily time from the model vs from every word simulated: each daily time's late
 * completion day, and the shortest time within NEAR_SHARE of an hour's (the coach's own
 * tolerance), by both.
 */
(process.env.VALIDATE_REC ? test : test.skip)(
  'recommendation: model vs every word simulated',
  () => {
    const out = process.env.VALIDATE_OUT!;
    const MINUTES = [5, 10, 15, 20, 30, 45, 60];
    const cases: Scenario[] = [
      { name: 'rec new 600', words: 600, minutes: 0, profile: 'new' },
      { name: 'rec new 1210', words: 1210, minutes: 0, profile: 'new' },
      { name: 'rec forgetful 600', words: 600, minutes: 0, profile: 'forgetful' },
      { name: 'rec busy 1210', words: 1210, minutes: 0, profile: 'busy' },
    ];
    const pick = (late: (number | null)[]) => {
      const hour = late.at(-1);
      if (hour === null || hour === undefined) return null;
      const k = late.findIndex((l) => l !== null && l <= hour * 1.15);
      return MINUTES[k];
    };
    for (const c of cases.filter(
      (x) => !process.env.VALIDATE_ONLY || x.name.includes(process.env.VALIDATE_ONLY),
    )) {
      const ref: (number | null)[][] = [];
      const SEEDS = [1, 2, 3, 4];
      // model[seed][minutes] = [likely, late]; the sweep's cost per seed (all seven times).
      const model: (number | null)[][][] = SEEDS.map(() => []);
      const sweepMs: number[] = SEEDS.map(() => 0);
      for (const minutes of MINUTES) {
        const s = { ...c, minutes };
        const full = forecastMemorization(inputFor(s, s.words, 1, 64));
        ref.push(fromRuns(full).completed);
        SEEDS.forEach((seed, k) => {
          const t = performance.now();
          const deck = deckForecast(forecastMemorization(inputFor(s, DEFAULT_MAX_WORDS, seed)));
          sweepMs[k] += performance.now() - t;
          model[k].push([dayAt(deck.completed, 0.5), dayAt(deck.completed, 0.8)]);
        });
      }
      appendFileSync(
        out,
        JSON.stringify({
          name: c.name,
          minutes: MINUTES,
          reference: ref,
          model,
          sweepMs: sweepMs.map(Math.round),
          recommended: {
            reference: pick(ref.map((r) => r[1])),
            model: model.map((m) => pick(m.map((x) => x[1]))),
          },
        }) + '\n',
      );
    }
  },
  24 * 3_600_000,
);

/**
 * Precision and cost (adaptive run counts): for a few scenarios, six model seeds at 16–128 runs
 * (slices of one 128-run forecast: runs are independent) and a 320-word sample; each with a
 * bootstrap over its own runs (can a forecast tell its own uncertainty?), and the reference's
 * own completion days (are "likely" and "late" at 50% and 80% of the real outcomes?).
 */
(process.env.VALIDATE_PREC ? test : test.skip)(
  'precision: run counts, sample size, bootstrap, calibration',
  () => {
    const out = process.env.VALIDATE_OUT!;
    const cases: Scenario[] = [
      { name: 'prec new 300 30m', words: 300, minutes: 30, profile: 'new' },
      { name: 'prec new 1210 30m', words: 1210, minutes: 30, profile: 'new' },
      { name: 'prec new 2000 60m', words: 2000, minutes: 60, profile: 'new' },
      { name: 'prec steady 1210 60m', words: 1210, minutes: 60, profile: 'steady' },
      { name: 'prec forgetful 1210 30m', words: 1210, minutes: 30, profile: 'forgetful' },
      { name: 'prec busy 1210 15m', words: 1210, minutes: 15, profile: 'busy' },
    ];
    const read = (deck: ReturnType<typeof deckForecast>) => ({
      completed: [dayAt(deck.completed, 0.5), dayAt(deck.completed, 0.8)],
      h95: [heldAt(deck, 0.95, 0.5), heldAt(deck, 0.95, 0.8)],
    });
    let rng = 12345;
    const random = () => (rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648;
    const bootstrap = (f: MemorizationForecast, times = 30) => {
      const likely: number[] = [];
      const late: number[] = [];
      for (let b = 0; b < times; b++) {
        const runs = f.runs.map(() => f.runs[Math.floor(random() * f.runs.length)]);
        const r = read(deckForecast({ ...f, runs }));
        if (r.completed[0] !== null) likely.push(r.completed[0]);
        if (r.completed[1] !== null) late.push(r.completed[1]);
      }
      const sd = (xs: number[]) => {
        if (xs.length < 2) return null;
        const m = xs.reduce((a, b) => a + b, 0) / xs.length;
        return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
      };
      return [sd(likely), sd(late)];
    };
    for (const c of cases.filter(
      (x) => !process.env.VALIDATE_ONLY || x.name.includes(process.env.VALIDATE_ONLY),
    )) {
      const full = forecastMemorization(inputFor(c, c.words, 1, REF_RUNS));
      const refCompleted = full.runs.map((r) => r.completed);
      const refH95 = full.runs.map((r) => heldFrom(r.coverage, 0.95));
      const configs: Record<string, unknown[]> = {};
      for (let seed = 11; seed <= 16; seed++) {
        let t = performance.now();
        const f = forecastMemorization(inputFor(c, DEFAULT_MAX_WORDS, seed, 128));
        const perRunMs = (performance.now() - t) / 128;
        for (const k of [16, 32, 64, 128]) {
          const part = { ...f, runs: f.runs.slice(0, k) };
          (configs[`160x${k}`] ??= []).push({
            ...read(deckForecast(part)),
            boot: k === 32 || k === 64 ? bootstrap(part) : null,
            ms: Math.round(perRunMs * k),
          });
        }
        t = performance.now();
        const big = forecastMemorization(inputFor(c, 320, seed, 64));
        const bigMs = performance.now() - t;
        (configs['320x64'] ??= []).push({ ...read(deckForecast(big)), ms: Math.round(bigMs) });
      }
      appendFileSync(
        out,
        JSON.stringify({
          name: c.name,
          reference: { completed: refCompleted, h95: refH95 },
          configs,
        }) + '\n',
      );
    }
  },
  24 * 3_600_000,
);

/**
 * The tail's starting point: completion from the default sample (seeds 1–2) with the tail fitted
 * past different shares, against the reference already measured (VALIDATE_REF: the main run's
 * results).
 */
(process.env.VALIDATE_TAIL ? test : test.skip)(
  'tail start: completion error by where the tail starts',
  () => {
    const out = process.env.VALIDATE_OUT!;
    const lines: string = readFileSync(process.env.VALIDATE_REF!, 'utf8');
    const refs = new Map(
      lines
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l))
        .map((d: { name: string; reference: { completed: (number | null)[] } }) => [
          d.name,
          d.reference.completed,
        ]),
    );
    for (const s of SCENARIOS.filter((x) => refs.has(x.name))) {
      const result: Record<string, (number | null)[][]> = {};
      for (const seed of [1, 2]) {
        const f = forecastMemorization(inputFor(s, DEFAULT_MAX_WORDS, seed));
        for (const tailFrom of [0.95, 0.98, 0.99, 0.995]) {
          const deck = deckForecast(f, { tailFrom });
          (result[String(tailFrom)] ??= []).push([
            dayAt(deck.completed, 0.5),
            dayAt(deck.completed, 0.8),
          ]);
        }
      }
      appendFileSync(
        out,
        JSON.stringify({ name: s.name, reference: refs.get(s.name), result }) + '\n',
      );
    }
  },
  24 * 3_600_000,
);

/**
 * Recommendation, cheaper: the model alone against the recommendation reference already
 * measured (VALIDATE_REF: rec results), at the final model settings: 32 or 16 runs, a two-year
 * or one-year horizon (the app's), and two tolerances (15% of the hour's late day; or 15% or
 * three weeks, whichever is larger), each over four seeds, with the sweep's cost.
 */
(process.env.VALIDATE_RECMODEL ? test : test.skip)(
  'recommendation: cheaper sweeps',
  () => {
    const out = process.env.VALIDATE_OUT!;
    const lines: string = readFileSync(process.env.VALIDATE_REF!, 'utf8');
    const refs = lines
      .trim()
      .split('\n')
      .map(
        (l) => JSON.parse(l) as { name: string; minutes: number[]; reference: (number | null)[][] },
      );
    const profileOf = (name: string): Profile =>
      (['new', 'steady', 'forgetful', 'strong', 'busy'] as const).find((p) => name.includes(p))!;
    const pickWith = (minutes: number[], late: (number | null)[], weeks: boolean) => {
      const hour = late.at(-1);
      if (hour === null || hour === undefined) return null;
      const tolerance = weeks ? Math.max(hour * 0.15, 21) : hour * 0.15;
      const k = late.findIndex((l) => l !== null && l <= hour + tolerance);
      return minutes[k];
    };
    for (const ref of refs) {
      const words = Number(ref.name.split(' ').at(-1));
      const profile = profileOf(ref.name);
      const variants: Record<string, unknown> = {};
      for (const [label, runs, horizon] of [
        ['32 runs, 2 years', 32, 730],
        ['16 runs, 2 years', 16, 730],
        ['32 runs, 1 year', 32, 365],
        ['16 runs, 1 year', 16, 365],
      ] as const) {
        const seeds = [1, 2, 3, 4].map((seed) => {
          const t = performance.now();
          const late = ref.minutes.map((minutes) => {
            const input = {
              ...inputFor(
                { name: ref.name, words, minutes, profile },
                DEFAULT_MAX_WORDS,
                seed,
                runs,
              ),
              horizon,
            };
            return dayAt(deckForecast(forecastMemorization(input)).completed, 0.8);
          });
          return {
            late,
            ms: Math.round(performance.now() - t),
            pick: pickWith(ref.minutes, late, false),
            pickWeeks: pickWith(ref.minutes, late, true),
          };
        });
        variants[label] = seeds;
      }
      appendFileSync(
        out,
        JSON.stringify({
          name: ref.name,
          reference: {
            late: ref.reference.map((r) => r[1]),
            pick: pickWith(
              ref.minutes,
              ref.reference.map((r) => r[1]),
              false,
            ),
            pickWeeks: pickWith(
              ref.minutes,
              ref.reference.map((r) => r[1]),
              true,
            ),
          },
          variants,
        }) + '\n',
      );
    }
  },
  24 * 3_600_000,
);

/**
 * Timings at the app's settings (one-year horizon), run alone: one sampled forecast at 16, 32
 * and 64 runs and the deck model, for the sizes and profiles above.
 */
(process.env.VALIDATE_TIME ? test : test.skip)(
  'timings at the app settings',
  () => {
    const out = process.env.VALIDATE_OUT!;
    for (const [words, profile] of [
      [300, 'new'],
      [1210, 'new'],
      [2000, 'new'],
      [1210, 'steady'],
      [1210, 'busy'],
      [1210, 'forgetful'],
    ] as const) {
      const s: Scenario = { name: `time ${profile} ${words}`, words, minutes: 30, profile };
      const result: Record<string, number> = {};
      for (const runs of [16, 32, 64]) {
        const times: number[] = [];
        for (const seed of [1, 2, 3]) {
          const t = performance.now();
          const f = forecastMemorization({
            ...inputFor(s, DEFAULT_MAX_WORDS, seed, runs),
            horizon: 365,
          });
          const simMs = performance.now() - t;
          const t2 = performance.now();
          deckForecast(f);
          times.push(simMs);
          result[`model ${runs}`] = Math.round(performance.now() - t2);
        }
        result[`forecast ${runs}`] = Math.round(times.sort((a, b) => a - b)[1]);
      }
      appendFileSync(out, JSON.stringify({ name: s.name, ...result }) + '\n');
    }
  },
  3_600_000,
);

/**
 * The adaptive flow (allWordsPlan.ts) at the app's one-year horizon, against the references
 * already measured (VALIDATE_REF: main results; VALIDATE_REC_REF: recommendation results;
 * VALIDATE_PREC_REF: precision results with every reference run's completion day).
 */
(process.env.VALIDATE_ADAPT ? test : test.skip)(
  'adaptive flow: periods, deadlines, recommendations, calibration',
  async () => {
    if (process.env.VALIDATE_FSRS === 'lean') setSimulationFsrs('lean');
    const out = process.env.VALIDATE_OUT!;
    const readLines = (path: string) =>
      readFileSync(path, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l));
    const YEAR = 365;
    const atYear = (s: Scenario, seed: number) => ({
      ...inputFor(s, DEFAULT_MAX_WORDS, seed),
      horizon: YEAR,
    });
    const part = process.env.VALIDATE_PART ?? 'ABCD';

    if (part.includes('A')) {
      for (const ref of readLines(process.env.VALIDATE_REF!)) {
        const s = SCENARIOS.find((x) => x.name === ref.name)!;
        for (const seed of [1, 2, 3]) {
          let t = performance.now();
          const planner = new AllWordsPlanner(atYear(s, seed));
          const a = await planner.period(s.minutes);
          const ms = performance.now() - t;
          // Deadlines inside the year: the verdict against the reference chance.
          const verdicts = [];
          for (const c of ref.chances.reference as { day: number; completed: number }[]) {
            if (c.day >= YEAR) continue;
            const d = await planner.deadline(
              s.minutes,
              c.day,
              s.profile === 'new' ? { kind: 'ownPace' } : { kind: 'ownPace' },
            );
            verdicts.push({
              day: c.day,
              reference: c.completed,
              verdict: d.verdict,
              chance: d.chance,
            });
          }
          t = performance.now();
          const fixed = deckForecast(forecastMemorization({ ...atYear(s, seed), runs: 32 }));
          const fixedMs = performance.now() - t;
          appendFileSync(
            out,
            JSON.stringify({
              part: 'A',
              name: s.name,
              seed,
              reference: ref.reference.completed,
              adaptive: { ...a.period, runs: a.runs, days: a.days, ms: Math.round(ms) },
              fixed32: {
                likely: dayAt(fixed.completed, 0.5),
                late: dayAt(fixed.completed, 0.8),
                ms: Math.round(fixedMs),
              },
              verdicts,
              work: planner.work,
            }) + '\n',
          );
        }
      }
    }
    if (part.includes('C')) {
      for (const ref of readLines(process.env.VALIDATE_REC_REF!)) {
        const words = Number(ref.name.split(' ').at(-1));
        const profile = (['new', 'steady', 'forgetful', 'strong', 'busy'] as const).find((p) =>
          ref.name.includes(p),
        )!;
        const s: Scenario = { name: ref.name, words, minutes: 60, profile };
        for (const seed of [1, 2, 3, 4]) {
          const t = performance.now();
          const planner = new AllWordsPlanner(atYear(s, seed));
          const r = await planner.recommend();
          appendFileSync(
            out,
            JSON.stringify({
              part: 'C',
              name: ref.name,
              seed,
              referencePick: ref.recommended.reference,
              pick: r?.minutes ?? null,
              period: r?.answer.period ?? null,
              ms: Math.round(performance.now() - t),
              work: planner.work,
            }) + '\n',
          );
        }
      }
    }
    if (part.includes('D')) {
      for (const ref of readLines(process.env.VALIDATE_PREC_REF!)) {
        const name = String(ref.name).replace('prec ', '');
        const s = SCENARIOS.find((x) => x.name === name);
        if (!s) continue;
        for (let seed = 11; seed <= 16; seed++) {
          const a = await new AllWordsPlanner(atYear(s, seed)).period(s.minutes);
          appendFileSync(
            out,
            JSON.stringify({
              part: 'D',
              name,
              seed,
              period: a.period,
              runs: a.runs,
              refCompleted: ref.reference.completed,
            }) + '\n',
          );
        }
      }
    }
  },
  24 * 3_600_000,
);
