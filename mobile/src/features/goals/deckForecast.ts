// The deck model (P4b): what a sampled forecast says about the whole deck of N words.
//
// A sampled forecast simulates at most `maxWords` words, each standing for several. That keeps
// what the words share right (each simulated word carries its share of the daily time, the
// review backlog and the learner's recall), but not what is individual: the share memorized on
// a day is as noisy as a deck of `maxWords` words (so a target near the plateau, like 95%, is
// touched too early), and "every word memorized at least once" is the latest of only
// `maxWords` words (too early for a larger deck). This model keeps the shared conditions from
// the runs and works out the individual part for N words:
// - the share memorized on a day: the runs' mean, with the spread a deck of N words has (the
//   runs' shared variation plus the binomial spread of N words, not of the sample);
// - every word memorized at least once: words are conditionally independent given the shared
//   conditions, so it is the product of each word's chance, from the pooled time each simulated
//   word took to be memorized the first time (new words: from their first day; words started
//   before: each sampled word with its own record), with an exponential tail past the pooled
//   95th percentile so a rare slow word is not cut off at the slowest simulated one;
// - completion (P4b definition): the first day on or after that with at least 95% memorized.
// Validated against simulations of every word (deckForecast.validation.test.ts) before use.
import { COMPLETION_HELD, type MemorizationForecast } from './memorization';

export type DeckForecast = {
  /** Expected share of the deck memorized at the end of each day. */
  coverage: Float64Array;
  /** The spread (standard deviation) of a deck's share on each day. */
  coverageSd: Float64Array;
  /**
   * Each run's share by day as a deck of N words would move: the run's own path around the
   * mean, its deviation shrunk from the sample's spread to the deck's (same ups and downs, the
   * size a deck of N words has). First passages (a milestone's day) are read from these.
   */
  paths: Float32Array[];
  /** Chance every word has been memorized at least once by the end of each day. */
  allOnce: Float64Array;
  /** Chance the all-word goal is complete by the end of each day. */
  completed: Float64Array;
  /** Whether the slow tail could be estimated (enough words memorized late in the runs). */
  tailEstimable: boolean;
};

/**
 * Where the fitted tail starts for new words: the share of word paths read as they are. 0.98
 * from the validation (2026-12-09): 0.95 fitted the bulk, not the rare slow words, and made
 * strong learners' completion up to 24% early; past 0.98 too few paths remain (noisy).
 */
export const TAIL_FROM = 0.98;
/** The same for words studied before (32 paths each: a higher share would be their slowest). */
const TAIL_FROM_STUDIED = 0.95;
/** New words are grouped by the week they started. */
const START_GROUP_DAYS = 7;
/** Fewest simulated word paths in a group (else it joins its neighbour). */
const MIN_GROUP = 400;

/** Standard normal CDF (Abramowitz–Stegun 7.1.26, error < 1.5e-7). */
function phi(z: number): number {
  const t = 1 / (1 + 0.3275911 * (Math.abs(z) / Math.SQRT2));
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** Chance a deck's share is at least `target` on a day (normal approximation). */
export function chanceAtLeast(deck: DeckForecast, day: number, target: number): number {
  const c = deck.coverage[day];
  const sd = deck.coverageSd[day];
  if (sd <= 1e-9) return c >= target - 1e-6 ? 1 : 0;
  return phi((c - target + 1e-6) / sd);
}

/**
 * Time-to-first-memorized distribution from observations (days after the start; null: not by
 * the end of the horizon, censored at `limit`), as a CDF by day with an exponential tail.
 */
type Times = { t: number | null; limit: number }[];

/** The 95th percentile of observed times and the tail's mean excess past it (censored too). */
function tailOf(
  times: Times,
  tailFrom: number,
): { q: number | null; excess: number; events: number } {
  const observed = times
    .filter((x) => x.t !== null)
    .map((x) => x.t!)
    .sort((a, b) => a - b);
  const at = Math.ceil(tailFrom * times.length);
  const q = at >= 1 && observed.length >= at ? observed[at - 1] : null;
  let excess = 0;
  let events = 0;
  if (q !== null) {
    for (const x of times) {
      if (x.t !== null && x.t > q) {
        excess += x.t - q;
        events++;
      } else if (x.t === null && x.limit > q) excess += x.limit - q;
    }
  }
  return { q, excess, events };
}

function timeCdf(
  times: Times,
  days: number,
  tailFrom: number,
  pooledTail?: { excess: number; events: number },
): { cdf: Float64Array; estimable: boolean } {
  const cdf = new Float64Array(days + 1);
  if (times.length === 0) return { cdf: cdf.fill(1), estimable: true };
  const observed = times
    .filter((x) => x.t !== null)
    .map((x) => x.t!)
    .sort((a, b) => a - b);
  const n = times.length;
  // Exponential tail past q: mean excess, censored observations counted to their limit.
  const own = tailOf(times, tailFrom);
  const { q } = own;
  const { excess, events } = pooledTail ?? own;
  const estimable = q !== null && events >= 3;
  const mean = events > 0 ? excess / events : Infinity;
  let k = 0;
  for (let d = 0; d <= days; d++) {
    while (k < observed.length && observed[k] <= d) k++;
    if (q === null || d <= q) cdf[d] = k / n;
    else cdf[d] = 1 - (1 - tailFrom) * Math.exp(-(d - q) / mean);
  }
  return { cdf, estimable };
}

/** The deck model from a sampled forecast's runs (see the file comment). */
export function deckForecast(
  forecast: MemorizationForecast,
  { tailFrom = TAIL_FROM }: { tailFrom?: number } = {},
): DeckForecast {
  const { runs, horizon, totalWords } = forecast;
  const R = runs.length;
  const coverage = new Float64Array(horizon);
  const coverageSd = new Float64Array(horizon);
  const allOnce = new Float64Array(horizon);
  const completed = new Float64Array(horizon);
  if (R === 0 || totalWords === 0)
    return { coverage, coverageSd, paths: [], allOnce, completed, tailEstimable: false };

  // The share memorized: mean over runs; shared spread = runs' spread minus the sample's own.
  const scale = new Float64Array(horizon);
  const words = runs[0].words;
  const W = words.reduce((s, w) => s + w.weight, 0);
  const w2 = words.reduce((s, w) => s + w.weight * w.weight, 0) / (W * W);
  for (let d = 0; d < horizon; d++) {
    let sum = 0;
    let sq = 0;
    for (const r of runs) {
      sum += r.coverage[d];
      sq += r.coverage[d] * r.coverage[d];
    }
    const c = sum / R;
    const between = Math.max(0, (R > 1 ? (sq - R * c * c) / (R - 1) : 0) - c * (1 - c) * w2);
    coverage[d] = c;
    coverageSd[d] = Math.sqrt(between + (c * (1 - c)) / totalWords);
    // Observed spread across the sample's runs → the deck's spread.
    const sampleVar = between + c * (1 - c) * w2;
    scale[d] = sampleVar <= 1e-12 ? 1 : Math.min(1, coverageSd[d] / Math.sqrt(sampleVar));
  }
  const paths = runs.map((r) => {
    const path = new Float32Array(horizon);
    for (let d = 0; d < horizon; d++) {
      path[d] = coverage[d] + (r.coverage[d] - coverage[d]) * scale[d];
    }
    return path;
  });

  // Every word at least once. New words: the time from their first day, by the week they
  // started (later words meet a heavier review load: pooling all weeks made "every word"
  // too early), with one tail shape pooled over the weeks; the deck's new words start on each
  // day as the runs started them on average.
  const byWeek = new Map<number, Times>();
  const startsOn = new Float64Array(horizon);
  // Words started before today: each sampled word its own distribution (they differ).
  const before = new Map<number, { t: number | null; limit: number }[]>();
  const beforeWeight = new Map<number, number>();
  for (const r of runs) {
    r.words.forEach((w, k) => {
      if (w.start >= 0) {
        const week = Math.floor(w.start / START_GROUP_DAYS);
        const list = byWeek.get(week) ?? [];
        list.push({ t: w.first === null ? null : w.first - w.start, limit: horizon - 1 - w.start });
        byWeek.set(week, list);
      } else if (w.first !== -1) {
        const list = before.get(k) ?? [];
        list.push({ t: w.first, limit: horizon - 1 });
        before.set(k, list);
        beforeWeight.set(k, w.weight);
      }
    });
    for (let d = 0; d < horizon; d++) startsOn[d] += r.newWords[d] / R;
  }
  const notStartedReal =
    totalWords - words.filter((w) => w.start < 0).reduce((s, w) => s + w.weight, 0);
  const startedInRuns = startsOn.reduce((s, x) => s + x, 0);
  // Weeks with few simulated words join the week before (enough for their 95th percentile).
  const groups: { from: number; times: Times }[] = [];
  for (const week of [...byWeek.keys()].sort((a, b) => a - b)) {
    const times = byWeek.get(week)!;
    const last = groups.at(-1);
    if (last && last.times.length < MIN_GROUP) last.times.push(...times);
    else groups.push({ from: week * START_GROUP_DAYS, times });
  }
  if (groups.length > 1 && groups.at(-1)!.times.length < MIN_GROUP) {
    const small = groups.pop()!;
    groups.at(-1)!.times.push(...small.times);
  }
  const newTail = { excess: 0, events: 0 };
  for (const g of groups) {
    const t = tailOf(g.times, tailFrom);
    newTail.excess += t.excess;
    newTail.events += t.events;
  }
  const cdfs = groups.map((g) => ({
    from: g.from,
    ...timeCdf(g.times, horizon, tailFrom, newTail),
  }));
  const cdfFor = (day: number) => {
    let found = cdfs[0];
    for (const c of cdfs) if (c.from <= day) found = c;
    return found;
  };
  let tailEstimable = notStartedReal <= 0 || cdfs.every((c) => c.estimable);
  // Words not started within the horizon in some runs: never all memorized in those runs.
  const unstarted = Math.max(0, notStartedReal - startedInRuns);

  const logAll = new Float64Array(horizon);
  // Each group's log CDF once (the same numbers as taking the log on every day: bit for bit).
  const logs = new Map<Float64Array, Float64Array>();
  for (let i = 0; i < horizon; i++) {
    const n = startsOn[i];
    if (n <= 0) continue;
    const { cdf } = cdfFor(i);
    let logCdf = logs.get(cdf);
    if (!logCdf) {
      logCdf = cdf.map((f) => (f <= 0 ? -Infinity : Math.log(f)));
      logs.set(cdf, logCdf);
    }
    for (let d = i; d < horizon; d++) {
      const lf = logCdf[d - i];
      logAll[d] += lf === -Infinity ? -Infinity : n * lf;
    }
    for (let d = 0; d < i; d++) logAll[d] = -Infinity;
  }
  // Pooling across sampled started words with a pooled tail shape keeps a short run count
  // from cutting the tail at the slowest of 32 runs.
  const beforeTail = { excess: 0, events: 0 };
  for (const times of before.values()) {
    const t = tailOf(times, TAIL_FROM_STUDIED);
    beforeTail.excess += t.excess;
    beforeTail.events += t.events;
  }
  for (const [k, times] of before) {
    const own = timeCdf(times, horizon, TAIL_FROM_STUDIED, beforeTail);
    if (!own.estimable) tailEstimable = false;
    const weight = beforeWeight.get(k)!;
    for (let d = 0; d < horizon; d++) {
      const f = own.cdf[d];
      logAll[d] += f <= 0 ? -Infinity : weight * Math.log(f);
    }
  }
  for (let d = 0; d < horizon; d++) allOnce[d] = unstarted > 0.5 ? 0 : Math.exp(logAll[d]);

  // Completion: the first day on or after "all once" with at least 95% memorized, run by run
  // (each run's own path): complete by d ⇔ all once by the last such day up to d.
  for (const path of paths) {
    let lastHeld = -1;
    for (let d = 0; d < horizon; d++) {
      if (path[d] >= COMPLETION_HELD - 1e-6) lastHeld = d;
      completed[d] += (lastHeld < 0 ? 0 : allOnce[lastHeld]) / R;
    }
  }
  return { coverage, coverageSd, paths, allOnce, completed, tailEstimable };
}

/** First day a chance curve reaches `share`, or null. */
export function dayAt(curve: Float64Array, share: number): number | null {
  const d = curve.findIndex((p) => p >= share - 1e-9);
  return d === -1 ? null : d;
}

/**
 * The first day the deck's share reaches `target` (a milestone's day), at a share of runs
 * (0.5: likely; 0.8: late), or null: not in the horizon.
 */
export function reachedAt(deck: DeckForecast, target: number, share: number): number | null {
  const days = deck.paths
    .map((path) => {
      const d = path.findIndex((c) => c >= target - 1e-6);
      return d === -1 ? Infinity : d;
    })
    .sort((a, b) => a - b);
  if (days.length === 0) return null;
  const v = days[Math.min(days.length - 1, Math.ceil(share * days.length) - 1)];
  return Number.isFinite(v) ? v : null;
}

/** Days a milestone must hold to count as held, not a brief touch at a peak. */
export const HELD_DAYS = 14;

/** The first day from which a path stays at or above `target` for HELD_DAYS days, or null. */
export function heldFrom(path: ArrayLike<number>, target: number): number | null {
  let run = 0;
  for (let d = 0; d < path.length; d++) {
    run = path[d] >= target - 1e-6 ? run + 1 : 0;
    if (run >= HELD_DAYS) return d - HELD_DAYS + 1;
  }
  return null;
}

/** The first day the deck's share reaches `target` and holds it, at a share of runs. */
export function heldAt(deck: DeckForecast, target: number, share: number): number | null {
  const days = deck.paths.map((path) => heldFrom(path, target) ?? Infinity).sort((a, b) => a - b);
  if (days.length === 0) return null;
  const v = days[Math.min(days.length - 1, Math.ceil(share * days.length) - 1)];
  return Number.isFinite(v) ? v : null;
}

/** First day the deck's share is at least `target` with chance `share` (held that day). */
export function coverageDayAt(deck: DeckForecast, target: number, share: number): number | null {
  for (let d = 0; d < deck.coverage.length; d++) {
    if (chanceAtLeast(deck, d, target) >= share) return d;
  }
  return null;
}
