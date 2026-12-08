// One planning result for a set of words (P2): what the coach recommends, what the plan card and
// the goal screens show, and what is saved, all from the memorization engine. The learner picks
// the words; the engine works out how much daily time is worth it, when the target is likely
// reached, whether more time would help, and, when it is slower than a typical learner's, why.
// Pure apart from the `simulate` it is given (the service passes the cached engine).
//
// Cost: every simulation is a full Monte Carlo forecast, so they are spent with care. A daily
// time is compared with a reference only as far as it could still be near it (a few weeks, not
// a year); the causes are looked for only when the plan is clearly slower than a typical
// learner's; the second opinions (a typical learner's plan, the 95% memory target) only when
// their cause was found. With the cache, changing the daily time re-simulates only that time.
import { checkDeadline, type DeadlineCheck } from './deadline';
import { MINUTE_CHOICES } from './goalChoices';
import { daysBetween, type DayKey } from './goalPlan';
import {
  reachedRange,
  TARGETS,
  type Calibration,
  type DayRange,
  type MemorizationForecast,
  type MemorizationInput,
  type Target,
} from './memorization';

export type Simulate = (input: MemorizationInput) => Promise<MemorizationForecast>;

/** The daily times the engine chooses among (the app's choices, shortest first). */
export const PLAN_MINUTES: readonly number[] = MINUTE_CHOICES.filter(
  (m): m is Exclude<(typeof MINUTE_CHOICES)[number], null> => m !== null,
);
const LONGEST = PLAN_MINUTES[PLAN_MINUTES.length - 1];

/**
 * "Nearly the same outcome": reaching the target at most this share of the reference's
 * memorization period later (at least a day), in most runs (each run against the same run of
 * the reference: the same random answers, so only the plan differs).
 */
export const NEAR_SHARE = 0.15;
/** "Most runs": as for the forecast's "possibly as late as". */
const MOST_RUNS = 0.8;
/** When the target isn't reached at all: nearly the same share of words memorized by then. */
const NEAR_COVERAGE = 0.05;
/** References are simulated this far first; the whole horizon only if not reached within it. */
const SHORT_HORIZON = 120;
/** The memory target that brings reviews back sooner (Settings' "high"). */
export const HIGH_RETENTION = 0.95;

export type LimitingFactor =
  /** More daily time would reach it meaningfully sooner. */
  | 'time'
  /** Reviews of the rest of the library take much of the daily time. */
  | 'workload'
  /** The learner's own record, a reliable one, shows much more forgetting than usual. */
  | 'recall'
  /** The record suggests much more forgetting, but is too short to rely on yet. */
  | 'confidence'
  /** None of these: memories need this long to settle (spaced reviews can't be hurried). */
  | 'consolidation';

/** Another plan worth knowing about, with its daily time and when it would get there. */
export type AlternativePlan = { minutes: number; reached: DayRange | null };

export type MemorizationPlan = {
  target: Target;
  totalWords: number;
  /** With no daily limit: elapsed time and spaced reviews alone. Null: not within the horizon. */
  earliest: DayRange | null;
  /**
   * The smallest daily time that gets nearly the earliest outcome (when no daily time does,
   * nearly what the longest gets; when not even unlimited time reaches the target, nearly as
   * many words by four months). For a provisional record that doesn't get there within four
   * months: a learner with usual memory's (see `typical`), to study by until the record is
   * reliable.
   */
  recommendedMinutes: number;
  /** The plan's daily time: the learner's, else the recommendation. */
  minutes: number;
  /**
   * When the target is likely reached with `minutes`; null: not within the horizon. (Dates
   * only: the forecasts behind them are simulated only as far as these need. The outlook
   * simulates the whole horizon when it shows other targets.)
   */
  reached: DayRange | null;
  /** Whether more daily time would reach it meaningfully sooner (or memorize meaningfully more). */
  moreTimeHelps: boolean;
  /** What holds it back, most first ('consolidation' alone when nothing else does). */
  limits: LimitingFactor[];
  /**
   * Only when the record is provisional and looks far worse than usual: a learner with usual
   * memory's plan (same words and library). Not this learner's date: a first plan to follow
   * while the record grows (when the record doesn't get there within four months, the
   * recommendation is this, and no date of the learner's own is given).
   */
  typical: AlternativePlan | null;
  /** Today's reviews, for saying what the rest of the library takes (when that is a cause). */
  reviews: ReviewLoad;
  /**
   * Only with a fixed deadline (the learner gave a day): whether the target is likely held on
   * it at `minutes`, why not and what would work. Nothing about deadlines is worked out without.
   */
  deadline: (DeadlineCheck & { beforeEarliest: boolean }) | null;
  /**
   * Only when a reliable record shows much more forgetting and the memory target is standard:
   * the plan with the high memory target (reviews come back sooner), when it gets there, and
   * meaningfully sooner (or at all, when this plan doesn't).
   */
  higherRetention: AlternativePlan | null;
};

export type ReviewLoad = {
  /** The goal's words due by the end of today. */
  goalDueToday: number;
  /** Answers the rest of the library needs today, overdue included (answers, not cards). */
  otherAnswersToday: number;
  /** The share of the daily time those take today (0–1; 1: all of it and more). */
  otherShareToday: number;
};

export type PlanInput = {
  /** The goal, library and learner as read now (daily time, new words, horizon set here). */
  base: MemorizationInput;
  target: Target;
  /** The learner's daily time, or null: recommend one. */
  minutes: number | null;
  confidence: Calibration['confidence'];
  /** A fixed deadline, only when the learner gives one. */
  deadline?: DayKey | null;
  /** Look for fewer words that fit the deadline (only once the day and time can't change). */
  offerFewerWords?: boolean;
};

type Over = Partial<MemorizationInput>;

export async function planMemorization(
  input: PlanInput,
  simulate: Simulate,
): Promise<MemorizationPlan> {
  const { base, target, confidence } = input;
  const sim = (over: Over, horizon: number) =>
    simulate({ ...base, newWords: { kind: 'ownPace' }, ...over, horizon });
  const reached = (forecast: MemorizationForecast) => reachedRange(forecast, target);
  /** A plan others are compared with: short first, the whole horizon if not reached within. */
  const reference = async (over: Over) => {
    if (base.horizon > SHORT_HORIZON) {
      const short = await sim(over, SHORT_HORIZON);
      if (reached(short)?.late) return short;
    }
    return sim(over, base.horizon);
  };
  /**
   * The smallest daily time near `unlimited` (nearly the longest's, when not even the longest
   * is near), with what it was compared with and the forecasts simulated on the way.
   */
  const recommendFor = async (over: Over, unlimited: MemorizationForecast) => {
    const seen = new Map<number, MemorizationForecast>();
    const at = async (minutes: number, ref: MemorizationForecast) => {
      const forecast = await sim(
        { ...over, minutesPerDay: minutes },
        comparisonHorizon(ref, target),
      );
      seen.set(minutes, forecast);
      return forecast;
    };
    let to = unlimited;
    if (!isNear(await at(LONGEST, to), to, target)) {
      to = reached(to) ? await reference({ ...over, minutesPerDay: LONGEST }) : seen.get(LONGEST)!;
      seen.set(LONGEST, to);
    }
    // Binary search: more time is (almost) never worse; the longest is near by construction.
    let low = 0;
    let high = PLAN_MINUTES.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (isNear(await at(PLAN_MINUTES[mid], to), to, target)) high = mid;
      else low = mid + 1;
    }
    return { minutes: PLAN_MINUTES[high], compared: to, seen };
  };
  /**
   * A daily time's forecast, as far as its date needs: one from the search when it has the
   * date (a shorter forecast is the start of the longer one), else a reference.
   */
  const forecastAt = async (
    over: Over,
    minutes: number,
    seen?: Map<number, MemorizationForecast>,
  ) => {
    const known = seen?.get(minutes);
    return known && reached(known)?.late ? known : reference({ ...over, minutesPerDay: minutes });
  };

  /** The deadline check at the plan's time (with the same simulations: the cache reuses them). */
  const deadlineFor = async (minutes: number, earliest: DayRange | null) => {
    if (!input.deadline) return null;
    const check = await checkDeadline(
      {
        base: { ...base, minutesPerDay: minutes },
        deadline: input.deadline,
        target,
        offerFewerWords: input.offerFewerWords ?? false,
      },
      simulate,
    );
    // Earlier than memories settle even with unlimited time: more days, whatever the time.
    // (No earliest date: the check's own reason says whether time would help.)
    const beforeEarliest = earliest !== null && input.deadline < earliest.likely;
    return { ...check, beforeEarliest };
  };

  const odds = base.recallOdds ?? 1;
  const usualMemory = { recallOdds: 1 };
  const unlimitedShort = await sim({ minutesPerDay: null }, Math.min(SHORT_HORIZON, base.horizon));

  // A short record that, taken at its word, doesn't get there within four months even with
  // unlimited time: no date from it. Plan as a learner with usual memory would (this library),
  // labelled as such, until the record grows.
  if (confidence === 'provisional' && odds < 1 && !reached(unlimitedShort)) {
    const usual = await recommendFor(
      usualMemory,
      await reference({ ...usualMemory, minutesPerDay: null }),
    );
    const typical = {
      minutes: usual.minutes,
      reached: reached(await forecastAt(usualMemory, usual.minutes, usual.seen)),
    };
    const minutes = input.minutes ?? usual.minutes;
    return {
      target,
      totalWords: unlimitedShort.totalWords,
      earliest: null,
      recommendedMinutes: usual.minutes,
      minutes,
      reached: null,
      moreTimeHelps: false,
      limits: ['confidence'],
      typical,
      higherRetention: null,
      reviews: reviewLoad(base, minutes),
      deadline: await deadlineFor(minutes, null),
    };
  }

  const unlimitedWhole =
    reached(unlimitedShort)?.late || base.horizon <= SHORT_HORIZON
      ? unlimitedShort
      : await sim({ minutesPerDay: null }, base.horizon);
  const earliest = reached(unlimitedWhole);
  // Not reached even with unlimited time: times compared by how much they memorize by then.
  const own = await recommendFor({}, earliest ? unlimitedWhole : unlimitedShort);
  const minutes = input.minutes ?? own.minutes;
  // More time never makes it later, so with no date from unlimited time there is none at all.
  const forecast = earliest
    ? await forecastAt({}, minutes, own.seen)
    : await sim({ minutesPerDay: minutes }, SHORT_HORIZON);

  // Causes, each removed in turn and kept if that makes a meaningful difference. Time: compared
  // with the longest choice when even that isn't near unlimited time (no choice gives more).
  const moreTimeHelps = !isNear(forecast, own.compared, target);
  const found: [LimitingFactor, MemorizationForecast][] = [];
  if (moreTimeHelps) found.push(['time', own.compared]);
  const hasWorkload = base.otherOverdue > 0 || base.otherAnswers.some((n) => n > 0);
  const free = { otherAnswers: [], otherOverdue: 0 };
  // (Each counterfactual keeps the plan's horizon when there is no date: words by then.)
  const counterfactual = (over: Over) =>
    earliest
      ? reference({ ...over, minutesPerDay: minutes })
      : sim({ ...over, minutesPerDay: minutes }, SHORT_HORIZON);
  if (odds < 1 || hasWorkload) {
    const typicalPlan = await counterfactual({
      ...(odds < 1 ? usualMemory : {}),
      ...(hasWorkload ? free : {}),
    });
    if (!isNear(forecast, typicalPlan, target)) {
      if (hasWorkload) {
        const better = odds < 1 ? await counterfactual(free) : typicalPlan;
        if (!isNear(forecast, better, target)) found.push(['workload', better]);
      }
      if (odds < 1) {
        const better = hasWorkload ? await counterfactual(usualMemory) : typicalPlan;
        if (!isNear(forecast, better, target)) {
          found.push([confidence === 'provisional' ? 'confidence' : 'recall', better]);
        }
      }
    }
  }
  const limits = found
    .map(([factor, better]) => ({ factor, by: advantage(forecast, better, target) }))
    .sort((a, b) => b.by - a.by)
    .map((l) => l.factor);
  if (limits.length === 0) limits.push('consolidation');

  // A provisional record that looks much worse than usual (but does get there): a typical
  // learner's plan alongside, for comparison.
  let typical: AlternativePlan | null = null;
  if (limits.includes('confidence')) {
    const usual = await recommendFor(
      usualMemory,
      await reference({ ...usualMemory, minutesPerDay: null }),
    );
    typical = {
      minutes: usual.minutes,
      reached: reached(await forecastAt(usualMemory, usual.minutes, usual.seen)),
    };
  }

  // Much more forgetting, reliably: would reviews coming back sooner get there sooner? A daily
  // time is searched for only when it gets there at all.
  let higherRetention: AlternativePlan | null = null;
  if (limits.includes('recall') && base.retention < HIGH_RETENTION) {
    const often = { retention: HIGH_RETENTION };
    const oftenUnlimited = await reference({ ...often, minutesPerDay: null });
    if (reached(oftenUnlimited)) {
      const plan = await recommendFor(often, oftenUnlimited);
      const when = reached(await forecastAt(often, plan.minutes, plan.seen));
      const mine = reached(forecast);
      const sooner =
        when !== null &&
        (mine === null || daysBetween(when.likely, mine.likely) > toleranceFor(forecast, target));
      if (sooner) higherRetention = { minutes: plan.minutes, reached: when };
    }
  }

  return {
    target,
    totalWords: forecast.totalWords,
    earliest,
    recommendedMinutes: own.minutes,
    minutes,
    reached: reached(forecast),
    moreTimeHelps,
    limits,
    typical,
    higherRetention,
    reviews: reviewLoad(base, minutes),
    deadline: await deadlineFor(minutes, earliest),
  };
}

/** Today's reviews: the goal's due words, the rest of the library's answers and their share. */
function reviewLoad(base: MemorizationInput, minutes: number): ReviewLoad {
  const end = new Date(base.now);
  end.setHours(24, 0, 0, 0);
  const goalDueToday = base.goalStarted.filter((p) => p.due.getTime() < end.getTime()).length;
  const otherAnswersToday = Math.round(base.otherOverdue + (base.otherAnswers[0] ?? 0));
  const seconds = otherAnswersToday * base.pace.secondsPerAnswer;
  return {
    goalDueToday,
    otherAnswersToday,
    otherShareToday: minutes > 0 ? Math.min(1, seconds / (minutes * 60)) : 1,
  };
}

// ---- Comparing forecasts --------------------------------------------------------------------

/** Days later than the reference that still count as near: a share of its period. */
function toleranceFor(reference: MemorizationForecast, target: Target): number {
  const range = reachedRange(reference, target);
  const days = range ? daysBetween(reference.today, range.likely) : reference.horizon;
  return Math.max(1, Math.round(NEAR_SHARE * days));
}

/**
 * How far a plan compared with `reference` needs simulating: past the reference's latest run
 * by the tolerance, a run not there by then isn't near anyway. (A run's first days don't depend
 * on how many follow, so a shorter forecast is the start of the longer one.)
 */
function comparisonHorizon(reference: MemorizationForecast, target: Target): number {
  if (!reachedRange(reference, target)) return reference.horizon;
  const k = TARGETS.indexOf(target);
  const latest = Math.max(...reference.runs.map((run) => run.reached[k] ?? 0));
  return Math.min(reference.horizon, latest + toleranceFor(reference, target) + 1);
}

/** How many days later `plan` reaches the target than `reference`, run by run. */
function delays(plan: MemorizationForecast, reference: MemorizationForecast, target: Target) {
  const k = TARGETS.indexOf(target);
  return plan.runs.map((run, r) => {
    const theirs = reference.runs[r]?.reached[k] ?? null;
    // The reference not there in this run: nothing to be later than.
    if (theirs === null) return 0;
    const mine = run.reached[k];
    return mine === null ? Infinity : Math.max(0, mine - theirs);
  });
}

/** How much less of the words `plan` has memorized than `reference` on the last common day. */
function shortfalls(plan: MemorizationForecast, reference: MemorizationForecast) {
  const last = Math.min(plan.horizon, reference.horizon) - 1;
  if (last < 0) return plan.runs.map(() => 0);
  return plan.runs.map((run, r) =>
    Math.max(0, (reference.runs[r]?.coverage[last] ?? 0) - run.coverage[last]),
  );
}

function mostRuns(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(MOST_RUNS * sorted.length) - 1)];
}

/** Whether `plan` gets nearly the reference's outcome. */
export function isNear(
  plan: MemorizationForecast,
  reference: MemorizationForecast,
  target: Target,
): boolean {
  if (!reachedRange(reference, target)) {
    return mostRuns(shortfalls(plan, reference)) <= NEAR_COVERAGE;
  }
  return mostRuns(delays(plan, reference, target)) <= toleranceFor(reference, target);
}

/** How much better `better` does than `plan`, for ordering causes (days, then words). */
function advantage(plan: MemorizationForecast, better: MemorizationForecast, target: Target) {
  if (!reachedRange(better, target)) return mostRuns(shortfalls(plan, better));
  return 1 + mostRuns(delays(plan, better, target));
}
