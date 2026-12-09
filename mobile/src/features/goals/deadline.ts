// Deadline feasibility (M2, docs/development-plan.md). A deadline means "the target share of
// the goal's words memorized on that day" (held then, not merely reached earlier), not "every
// word studied once". Every answer here is read from memorization simulations: the plan's own,
// one with no time limit (what elapsed time alone allows), more minutes, a later day, fewer
// words. Nothing is a fixed number of days. Pure: the simulation is passed in (`Simulate`), so
// the service can add caching and cancellation and tests can run it synchronously.
import { addDays, daysBetween, toDayKey, type DayKey } from './goalPlan';
import {
  chanceHeldOn,
  chanceReachedBy,
  coverageOn,
  firstLearningRange,
  type DayRange,
  type MemorizationForecast,
  type MemorizationInput,
  type NewWordRule,
  type Target,
} from './memorization';

/** Runs a memorization forecast (`forecastMemorizationAsync`, cached or cancellable). */
export type Simulate = (input: MemorizationInput) => Promise<MemorizationForecast>;

/** A chance at least this high is "likely" (the same share as a range's "possibly as late as"). */
export const LIKELY_CHANCE = 0.8;
/** At least this: "possible"; below: "unlikely". */
export const POSSIBLE_CHANCE = 0.5;
/** More daily time is worth suggesting only if it raises the chance at least this much. */
export const MEANINGFUL_GAIN = 0.15;
/** More daily time than this isn't a realistic suggestion. */
export const MAX_SUGGESTED_MINUTES = 120;

export type Likelihood = 'likely' | 'possible' | 'unlikely';

/**
 * Why a deadline isn't likely, from a simulation with no time limit (every word started today,
 * every review done): `time` (more daily minutes raise the chance meaningfully and enough time
 * makes it likely), `consolidation` (more minutes don't meaningfully help: memory needs more
 * elapsed days than there are), `both` (more time helps, but even unlimited time isn't enough).
 */
export type ShortfallReason = 'time' | 'consolidation' | 'both';

export type DeadlineAlternative =
  /** The fewest daily minutes (in steps of 5) that make the deadline likely. */
  | { kind: 'moreMinutes'; minutesPerDay: number; chance: number }
  /** The first day the target is likely held with the current minutes. */
  | { kind: 'laterDay'; day: DayKey; chance: number }
  /** About this many words (the goal made smaller) would likely be memorized by the deadline. */
  | { kind: 'fewerWords'; words: number; chance: number };

export type DeadlineCheck =
  /** 100% of a goal larger than the sample: the engine can't estimate it (no chance, no day). */
  | { estimable: false; deadline: DayKey; target: Target }
  | {
      estimable: true;
      deadline: DayKey;
      target: Target;
      /** How new words start in the chosen plan (the best of the simulated ways). */
      newWords: NewWordRule;
      /** The chosen plan's forecast (at least to the deadline). */
      forecast: MemorizationForecast;
      /** The share of runs at the target on the deadline (held, forgotten words count against). */
      chance: number;
      /** The share of runs that reached it at some point by the deadline. */
      reachedChance: number;
      likelihood: Likelihood;
      /** Null when likely. */
      reason: ShortfallReason | null;
      /** What is realistic on the deadline: the median share memorized, and the words. */
      realistic: { coverage: number; words: number };
      /** When every word is first studied (a separate milestone). */
      firstLearning: DayRange | null;
      /** Only when not likely; each from its own simulation. */
      alternatives: DeadlineAlternative[];
    };

export type DeadlineInput = {
  /** The goal, the library and the learner (`newWords` is chosen here). */
  base: MemorizationInput;
  deadline: DayKey;
  target: Target;
  /**
   * Whether to look for fewer words that would fit (default yes). The planner asks only once
   * the learner has said the day and the time can't change: the words come first.
   */
  offerFewerWords?: boolean;
  /**
   * A saved goal's rule (P3): judged as it is (Today runs it), not chosen again. Left out: the
   * gentlest spread that works best is chosen (and saved with the goal).
   */
  newWords?: NewWordRule;
};

const likelihoodOf = (chance: number): Likelihood =>
  chance >= LIKELY_CHANCE ? 'likely' : chance >= POSSIBLE_CHANCE ? 'possible' : 'unlikely';

/**
 * Checks a deadline: the plan's chance of holding the target on it, and when that isn't likely,
 * why and what would work instead.
 */
export async function checkDeadline(
  input: DeadlineInput,
  simulate: Simulate,
): Promise<DeadlineCheck> {
  const { base, deadline, target } = input;
  const today = toDayKey(base.now);
  const days = Math.max(1, daysBetween(today, deadline) + 1);
  // Chances on the deadline need only the days up to it (runs are seeded one by one, so those
  // days are the same as in a longer simulation).
  const at = (over: Partial<MemorizationInput>, horizon = days) =>
    simulate({ ...base, horizon, ...over });
  const chanceOf = (f: MemorizationForecast) => chanceHeldOn(f, target, deadline);

  // The plan: new words spread to leave consolidation time. The gentlest spread (new words over
  // the first four fifths of the days) unless starting them sooner holds the target more often.
  const gentle: NewWordRule = { kind: 'by', lastNewDay: addDays(today, lastNewIndex(days, 4 / 5)) };
  let newWords: NewWordRule = input.newWords ?? gentle;
  let forecast = await at({ newWords });
  if (target === 1 && forecast.sampled) return { estimable: false, deadline, target };
  if (!input.newWords && chanceOf(forecast) < LIKELY_CHANCE) {
    const soonest = await at({ newWords: { kind: 'ownPace' } });
    if (chanceOf(soonest) > chanceOf(forecast)) {
      newWords = { kind: 'ownPace' };
      forecast = soonest;
      const half: NewWordRule = {
        kind: 'by',
        lastNewDay: addDays(today, lastNewIndex(days, 1 / 2)),
      };
      const halfway = await at({ newWords: half });
      // As good as starting every word as soon as possible, but gentler: prefer it.
      if (chanceOf(halfway) >= chanceOf(soonest) - 0.05) {
        newWords = half;
        forecast = halfway;
      }
    }
  }
  const chance = chanceOf(forecast);
  const likelihood = likelihoodOf(chance);
  const coverage = coverageOn(forecast, deadline);
  const result = {
    estimable: true as const,
    deadline,
    target,
    newWords,
    forecast,
    chance,
    reachedChance: chanceReachedBy(forecast, target, deadline),
    likelihood,
    reason: null as ShortfallReason | null,
    realistic: { coverage, words: Math.round(coverage * forecast.totalWords) },
    firstLearning: firstLearningRange(forecast),
    alternatives: [] as DeadlineAlternative[],
  };
  if (likelihood === 'likely') return result;

  // Elapsed time alone: every word started today, every review done, no time limit.
  const unlimitedChance =
    base.minutesPerDay === null
      ? chance
      : chanceOf(await at({ minutesPerDay: null, newWords: { kind: 'ownPace' } }));
  const timeHelps = unlimitedChance - chance >= MEANINGFUL_GAIN;
  result.reason = !timeHelps ? 'consolidation' : unlimitedChance >= LIKELY_CHANCE ? 'time' : 'both';

  // More minutes: only when they would make it likely (never suggested just to look busy).
  if (result.reason === 'time' && base.minutesPerDay !== null) {
    const more = await fewestMinutes(base.minutesPerDay, async (minutesPerDay) =>
      chanceOf(await at({ minutesPerDay, newWords: { kind: 'ownPace' } })),
    );
    if (more && more.chance - chance >= MEANINGFUL_GAIN) {
      result.alternatives.push({ kind: 'moreMinutes', ...more });
    }
  }

  // A later day with the current minutes (new words as soon as they fit: the soonest it can be).
  // Looked for a little past the deadline first; the whole horizon only if not there.
  const farthest = Math.max(base.horizon, days);
  for (const horizon of [Math.min(farthest, days * 2 + 30), farthest]) {
    const soonest = await at({ newWords: { kind: 'ownPace' } }, horizon);
    const found = firstLikelyDay(soonest, target, days);
    if (found) {
      result.alternatives.push({ kind: 'laterDay', ...found });
      break;
    }
    if (horizon === farthest) break;
  }

  // Fewer words: the words realistic by then, as the share the target asks for; checked by
  // simulating that smaller goal (new words dropped first: the ones not studied yet).
  if (input.offerFewerWords === false) return result;
  const fewer = await fewerWords(base, result.realistic.words, target, async (words) => {
    const notStarted = words - base.goalStarted.length;
    if (notStarted < 0) return 0;
    return chanceOf(await at({ goalNotStarted: notStarted, newWords: { kind: 'ownPace' } }));
  });
  if (fewer) result.alternatives.push({ kind: 'fewerWords', ...fewer });
  return result;
}

/** The first day from index `from` on which the target is likely held; null: none simulated. */
function firstLikelyDay(forecast: MemorizationForecast, target: Target, from: number) {
  for (let i = from; i < forecast.horizon; i++) {
    const day = addDays(forecast.today, i);
    const chance = chanceHeldOn(forecast, target, day);
    if (chance >= LIKELY_CHANCE) return { day, chance };
  }
  return null;
}

/** The last day index new words start on, spreading them over `share` of `days`. */
function lastNewIndex(days: number, share: number): number {
  return Math.max(0, Math.ceil(days * share) - 1);
}

/**
 * The fewest minutes (5-minute steps above `current`) that make the deadline likely, by binary
 * search. More time almost always helps, but not always on one exact day: words studied
 * together come due together, and a wave of lapses can dip the share memorized for a while.
 * So the result may not be the very fewest, but every suggested value was itself simulated.
 */
async function fewestMinutes(
  current: number,
  chanceAt: (minutes: number) => Promise<number>,
): Promise<{ minutesPerDay: number; chance: number } | null> {
  const step = 5;
  let low = Math.floor(current / step) + 1;
  let high = Math.floor(MAX_SUGGESTED_MINUTES / step);
  if (low > high) return null;
  const top = await chanceAt(high * step);
  if (top < LIKELY_CHANCE) return null;
  let found = { minutesPerDay: high * step, chance: top };
  high--;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const c = await chanceAt(mid * step);
    if (c >= LIKELY_CHANCE) {
      found = { minutesPerDay: mid * step, chance: c };
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  return found;
}

/**
 * The largest goal (at most a few tries) likely held on the deadline, starting from the words
 * realistic by then divided by the target. Null if even a much smaller goal isn't likely.
 */
async function fewerWords(
  base: MemorizationInput,
  realisticWords: number,
  target: Target,
  chanceWith: (words: number) => Promise<number>,
): Promise<{ words: number; chance: number } | null> {
  const total = base.goalStarted.length + base.goalNotStarted;
  let words = Math.min(total - 1, Math.floor(realisticWords / target));
  for (let tries = 0; tries < 3 && words >= Math.max(1, base.goalStarted.length); tries++) {
    const chance = await chanceWith(words);
    if (chance >= LIKELY_CHANCE) return { words, chance };
    words = Math.floor(words * 0.85);
  }
  return null;
}
