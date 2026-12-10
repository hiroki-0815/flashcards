// A lean copy of ts-fsrs's scheduler for simulations only (approved 2026-12-10): the same FSRS-6
// algorithm, memory model, learning steps and fuzz as `review` in scheduler.ts, without the
// library's per-answer overhead (a scheduler object, four card copies, the decay constants
// recomputed for every recall, and a seeded generator built up to three times per answer where
// one number is needed). The app's own answers always go through the library.
//
// Equivalence: fsrsLean.test.ts compares every field with the installed library over long random
// answer sequences (new, learning, review, relearning; all four grades; fuzz on and off; desired
// recall 0.7–0.97) and fails when the library's version changes, so an update is checked again
// before the lean path is trusted. Parameters (weights, interval modifier, steps, maximum
// interval) are read from the library's own scheduler, never copied.
import { fsrs, generatorParameters, type FSRS } from 'ts-fsrs';

import type { Progress, ReviewGrade } from './scheduler';

/** The ts-fsrs version this copy was written against and verified with. */
export const LEAN_FSRS_VERIFIED_VERSION = 'v5.4.2 using FSRS-6.0';

const NEW = 0;
const LEARNING = 1;
const REVIEW = 2;
const RELEARNING = 3;
const AGAIN = 1;
const HARD = 2;
const GOOD = 3;
const EASY = 4;
const GRADE: Record<ReviewGrade, number> = { again: AGAIN, hard: HARD, good: GOOD, easy: EASY };
const DAY_MS = 86_400_000;
const S_MIN = 1e-3;
const S_MAX = 36500;

const roundTo = (num: number, decimals: number) => {
  const factor = 10 ** decimals;
  return Math.round(num * factor) / factor;
};
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

type Steps = { minutes: number[] };
type Lean = {
  w: number[];
  decay: number;
  factor: number;
  intervalModifier: number;
  maximumInterval: number;
  shortTerm: boolean;
  fuzz: boolean;
  learning: Steps;
  relearning: Steps;
  /** init_difficulty(Easy), used by every difficulty update. */
  easyInitD: number;
};

function stepMinutes(step: string): number {
  const unit = step.slice(-1);
  const value = parseInt(step.slice(0, -1), 10);
  if (Number.isNaN(value) || !Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid step value: ${step}`);
  }
  if (unit === 'm') return value;
  if (unit === 'h') return value * 60;
  if (unit === 'd') return value * 1440;
  throw new Error(`Invalid step unit: ${step}`);
}

const leans = new Map<string, Lean>();
/** The library's scheduler for these settings (the same parameters `review` uses). */
const libraries = new Map<string, FSRS>();
function libraryFor(retention: number, fuzz: boolean): FSRS {
  const key = `${retention}:${fuzz}`;
  let f = libraries.get(key);
  if (!f) {
    f = fsrs(
      generatorParameters({
        enable_fuzz: fuzz,
        enable_short_term: true,
        request_retention: retention,
      }),
    );
    libraries.set(key, f);
  }
  return f;
}

function leanFor(retention: number, fuzz: boolean): Lean {
  const key = `${retention}:${fuzz}`;
  let lean = leans.get(key);
  if (!lean) {
    const library = libraryFor(retention, fuzz);
    const p = library.parameters;
    const w = Array.from(p.w);
    // computeDecayFactor, as the library computes it.
    const decay = -w[20];
    const factor = roundTo(Math.exp(Math.pow(decay, -1) * Math.log(0.9)) - 1, 8);
    lean = {
      w,
      decay,
      factor,
      intervalModifier: library.interval_modifier,
      maximumInterval: p.maximum_interval,
      shortTerm: p.enable_short_term,
      fuzz: p.enable_fuzz,
      learning: { minutes: p.learning_steps.map((s) => stepMinutes(String(s))) },
      relearning: { minutes: p.relearning_steps.map((s) => stepMinutes(String(s))) },
      easyInitD: roundTo(w[4] - Math.exp((EASY - 1) * w[5]) + 1, 8),
    };
    leans.set(key, lean);
  }
  return lean;
}

function forgettingCurve(l: Lean, t: number, s: number): number {
  return roundTo(Math.pow(1 + (l.factor * t) / s, l.decay), 8);
}

function initDifficulty(l: Lean, g: number) {
  return roundTo(l.w[4] - Math.exp((g - 1) * l.w[5]) + 1, 8);
}

function nextDifficulty(l: Lean, d: number, g: number) {
  const deltaD = -l.w[6] * (g - 3);
  const nextD = d + roundTo((deltaD * (10 - d)) / 9, 8);
  return clamp(roundTo(l.w[7] * l.easyInitD + (1 - l.w[7]) * nextD, 8), 1, 10);
}

/** FSRSAlgorithm.next_state (memory after an answer). */
function nextMemory(l: Lean, d: number, s: number, t: number, g: number, r?: number) {
  if (d === 0 && s === 0) {
    return { difficulty: clamp(initDifficulty(l, g), 1, 10), stability: Math.max(l.w[g - 1], 0.1) };
  }
  if (d < 1 || s < S_MIN)
    throw new Error(`Invalid memory state { difficulty: ${d}, stability: ${s} }`);
  const w = l.w;
  const rr = typeof r === 'number' ? r : forgettingCurve(l, t, s);
  let newS: number;
  if (t === 0 && l.shortTerm) {
    const sinc = Math.pow(s, -w[19]) * Math.exp(w[17] * (g - 3 + w[18]));
    const masked = g >= HARD ? Math.max(sinc, 1) : sinc;
    newS = roundTo(clamp(s * masked, S_MIN, S_MAX), 8);
  } else if (g === AGAIN) {
    const afterFail = roundTo(
      clamp(
        w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp((1 - rr) * w[14]),
        S_MIN,
        S_MAX,
      ),
      8,
    );
    const [w17, w18] = l.shortTerm ? [w[17], w[18]] : [0, 0];
    newS = clamp(roundTo(s / Math.exp(w17 * w18), 8), S_MIN, afterFail);
  } else {
    const hardPenalty = g === HARD ? w[15] : 1;
    const easyBonus = g === EASY ? w[16] : 1;
    newS = roundTo(
      clamp(
        s *
          (1 +
            Math.exp(w[8]) *
              (11 - d) *
              Math.pow(s, -w[9]) *
              (Math.exp((1 - rr) * w[10]) - 1) *
              hardPenalty *
              easyBonus),
        S_MIN,
        S_MAX,
      ),
      8,
    );
  }
  return { difficulty: nextDifficulty(l, d, g), stability: newS };
}

// Alea's first output for a seed (ts-fsrs's fuzz): only the first state word and the carry (1)
// enter the first number, and the first word comes from one pass over the seed after three
// passes over " " (constant, worked out once).
const MASH_START = (() => {
  let n = 4022871197;
  const words: number[] = [];
  for (let k = 0; k < 3; k++) {
    const data = ' ';
    for (let i = 0; i < data.length; i++) {
      n += data.charCodeAt(i);
      let h = 0.02519603282416938 * n;
      n = h >>> 0;
      h -= n;
      h *= n;
      n = h >>> 0;
      h -= n;
      n += h * 4294967296;
    }
    words.push((n >>> 0) * 2.3283064365386963e-10);
  }
  return { n, s0: words[0] };
})();

function fuzzFactor(seed: string): number {
  let n = MASH_START.n;
  for (let i = 0; i < seed.length; i++) {
    n += seed.charCodeAt(i);
    let h = 0.02519603282416938 * n;
    n = h >>> 0;
    h -= n;
    h *= n;
    n = h >>> 0;
    h -= n;
    n += h * 4294967296;
  }
  let s0 = MASH_START.s0 - (n >>> 0) * 2.3283064365386963e-10;
  if (s0 < 0) s0 += 1;
  const t = 2091639 * s0 + 2.3283064365386963e-10;
  return t - (t | 0);
}

/** ts-fsrs's `get_fuzz_range` (its ranges: 15% of 2.5–7 days, 10% of 7–20, 5% beyond; tested equal). */
export function fuzzRange(interval: number, elapsed: number, maximum: number) {
  const delta =
    1 +
    0.15 * Math.max(Math.min(interval, 7) - 2.5, 0) +
    0.1 * Math.max(Math.min(interval, 20) - 7, 0) +
    0.05 * Math.max(interval - 20, 0);
  const ivl = Math.min(interval, maximum);
  let min = Math.max(2, Math.round(ivl - delta));
  const max = Math.min(Math.round(ivl + delta), maximum);
  if (ivl > elapsed) min = Math.max(min, elapsed + 1);
  return { min: Math.min(min, max), max };
}

/** One answer's fuzz: drawn at most once (the library draws the same number every time). */
type Fuzz = { seed: string; value?: number };

function nextInterval(l: Lean, s: number, elapsed: number, fuzz: Fuzz): number {
  const ivl = Math.min(Math.max(1, Math.round(s * l.intervalModifier)), l.maximumInterval);
  if (!l.fuzz || ivl < 2.5) return Math.round(ivl);
  fuzz.value ??= fuzzFactor(fuzz.seed);
  const { min, max } = fuzzRange(ivl, elapsed, l.maximumInterval);
  return Math.floor(fuzz.value * (max - min + 1) + min);
}

/** BasicLearningStepsStrategy for one grade: [minutes, next step] or null (none). */
function stepFor(l: Lean, state: number, cur: number, g: number): [number, number] | null {
  const steps =
    state === RELEARNING || state === REVIEW ? l.relearning.minutes : l.learning.minutes;
  const n = steps.length;
  if (n === 0 || cur >= n) return null;
  if (state === REVIEW) return g === AGAIN ? [steps[Math.max(0, cur)], 0] : null;
  if (g === AGAIN) return [steps[0], 0];
  if (g === HARD) {
    return [n === 1 ? Math.round(steps[0] * 1.5) : Math.round((steps[0] + steps[1]) / 2), cur];
  }
  if (g === GOOD) {
    const next = cur + 1 >= 0 && cur + 1 < n ? steps[cur + 1] : null;
    if (next !== null && next) return [Math.round(next), cur + 1];
  }
  return null;
}

/**
 * `review(progress, grade, now, retention, { fuzz }).progress`, computed without the library's
 * overhead (see the file comment).
 */
export function leanReview(
  progress: Progress,
  grade: ReviewGrade,
  now: Date,
  retention: number,
  fuzz = true,
): Progress {
  const l = leanFor(retention, fuzz);
  const g = GRADE[grade];
  const nowMs = now.getTime();
  const last =
    progress.lastReview && progress.lastReview.getTime() > nowMs ? now : progress.lastReview;
  const state = progress.state;
  const elapsed =
    state !== NEW && last ? Math.floor(nowMs / DAY_MS) - Math.floor(last.getTime() / DAY_MS) : 0;
  const reps = progress.reps + 1;
  const f: Fuzz = { seed: `${nowMs}_${reps}_${progress.difficulty * progress.stability}` };
  const cur = progress.learningSteps || 0;
  const out: Progress = {
    due: progress.due,
    stability: progress.stability,
    difficulty: progress.difficulty,
    scheduledDays: progress.scheduledDays,
    learningSteps: cur,
    reps,
    lapses: progress.lapses,
    state,
    lastReview: now,
  };

  if (state === REVIEW) {
    const r = forgettingCurve(l, elapsed, progress.stability);
    const at = (gg: number) =>
      nextMemory(l, progress.difficulty, progress.stability, elapsed, gg, r);
    if (g === AGAIN) {
      const m = at(AGAIN);
      out.difficulty = m.difficulty;
      out.stability = m.stability;
      applySteps(l, out, cur, state, AGAIN, RELEARNING, nowMs, elapsed, f);
      out.lapses += 1;
      return out;
    }
    const hard = at(HARD);
    const good = at(GOOD);
    let hardI = nextInterval(l, hard.stability, elapsed, f);
    let goodI = nextInterval(l, good.stability, elapsed, f);
    hardI = Math.min(hardI, goodI);
    goodI = Math.max(goodI, hardI + 1);
    let m = good;
    let days = goodI;
    if (g === HARD) {
      m = hard;
      days = hardI;
    } else if (g === EASY) {
      m = at(EASY);
      days = Math.max(nextInterval(l, m.stability, elapsed, f), goodI + 1);
    }
    out.difficulty = m.difficulty;
    out.stability = m.stability;
    out.scheduledDays = days;
    out.due = new Date(nowMs + days * DAY_MS);
    out.state = REVIEW;
    out.learningSteps = 0;
    return out;
  }

  // New, Learning, Relearning: memory at the elapsed days, then the learning steps.
  const m = nextMemory(l, progress.difficulty, progress.stability, elapsed, g);
  out.difficulty = m.difficulty;
  out.stability = m.stability;
  applySteps(l, out, cur, state, g, state === NEW ? LEARNING : state, nowMs, elapsed, f);
  return out;
}

/** BasicScheduler.applyLearningSteps. */
function applySteps(
  l: Lean,
  out: Progress,
  cur: number,
  state: number,
  g: number,
  toState: number,
  nowMs: number,
  elapsed: number,
  f: Fuzz,
) {
  const step = stepFor(l, state, cur, g);
  const minutes = Math.max(0, step?.[0] ?? 0);
  const nextStep = Math.max(0, step?.[1] ?? 0);
  if (minutes > 0 && minutes < 1440) {
    out.learningSteps = nextStep;
    out.scheduledDays = 0;
    out.state = toState;
    out.due = new Date(nowMs + Math.round(minutes) * 60_000);
    return;
  }
  out.state = REVIEW;
  if (minutes >= 1440) {
    out.learningSteps = nextStep;
    out.due = new Date(nowMs + Math.round(minutes) * 60_000);
    out.scheduledDays = Math.floor(minutes / 1440);
  } else {
    out.learningSteps = 0;
    const interval = nextInterval(l, out.stability, elapsed, f);
    out.scheduledDays = interval;
    out.due = new Date(nowMs + interval * DAY_MS);
  }
}

/** `recallAt` (scheduler.ts), with the decay constants worked out once. */
export function leanRecallAt(
  progress: Pick<Progress, 'state' | 'stability' | 'lastReview'>,
  at: Date,
  retention = 0.9,
): number {
  if (!progress.lastReview || progress.state === NEW) return 0;
  const atMs = at.getTime();
  const lastMs = Math.min(progress.lastReview.getTime(), atMs);
  const t = Math.max(Math.floor((atMs - lastMs) / DAY_MS), 0);
  return forgettingCurve(leanFor(retention, true), t, +progress.stability.toFixed(8));
}

/** `daysUntilRecallBelow` (scheduler.ts) with the decay constants worked out once (tested equal). */
export function leanDaysUntilRecallBelow(stability: number, threshold: number): number {
  const l = leanFor(0.9, true);
  const s = +stability.toFixed(8);
  let t = Math.max(0, Math.floor((s * (Math.pow(threshold, 1 / l.decay) - 1)) / l.factor));
  for (let k = 0; k < 50 && forgettingCurve(l, t, s) >= threshold; k++) t++;
  for (let k = 0; k < 50 && t > 0 && forgettingCurve(l, t - 1, s) < threshold; k++) t--;
  return t;
}
