// One planning result for a set of words (P2): what the coach recommends, what the plan card and
// the goal screens show, and what is saved, all from the memorization engine. The learner picks
// the words; the engine works out how much daily time is worth it and when the target is likely
// reached (`planMemorization`), then, on request, what holds the plan back (`explainPlan`).
// Pure apart from the `simulate` it is given (the service passes the cached engine).
//
// Cost: every simulation is a full Monte Carlo forecast, so they are spent with care. A daily
// time is compared with the longest session only as far as it could still be near it (a few
// weeks, not a year); references are simulated four months first, a year only when needed; the
// causes and second opinions are worked out only when asked for (`explainPlan`, after the plan
// is shown: it reuses the plan's simulations through the cache), and each only when its cause
// is there. Changing the daily time re-simulates only that time.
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
 * "Nearly the same outcome": reaching the target at most this share of the longest session's
 * memorization period later (at least a day), in most runs (each run against the same run of
 * the longest session: the same random answers, so only the daily time differs).
 */
export const NEAR_SHARE = 0.15;
/** "Most runs": as for the forecast's "possibly as late as". */
const MOST_RUNS = 0.8;
/** When the target isn't reached at all: nearly the same share of words memorized by then. */
const NEAR_COVERAGE = 0.05;
/** References are simulated this far first; the whole horizon only if not reached within it. */
const SHORT_HORIZON = 120;
/** A routine is sized on this many first days (a typical day, once the first ones are past). */
const ROUTINE_DAYS = 28;
/**
 * Settings' "high" memory target: FSRS's desired recall, the chance of remembering a word when
 * it comes back for review (95% instead of 90%: reviews come back sooner). Not a goal's target,
 * which is the share of the goal's words memorized (90%, 95%, all).
 */
export const HIGH_DESIRED_RECALL = 0.95;

export type Recommendation =
  /** The smallest daily time that gets nearly what the longest session (60 min) gets. */
  | 'efficient'
  /**
   * No daily time offered reaches the target within the horizon: not an efficient plan but a
   * routine, the time a day's reviews and new words take (up to the longest session), to keep up
   * while the record shows how memory develops. Worked out again as the learner reviews.
   */
  | 'routine'
  /**
   * A short record that, taken at its word, doesn't get there within four months even with
   * unlimited time: no date of the learner's own; a learner with usual memory's efficient time
   * (`typical`), labelled as such, until the record is reliable.
   */
  | 'usualLearner';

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
  /** What kind of recommendation `recommendedMinutes` is. */
  recommendation: Recommendation;
  recommendedMinutes: number;
  /** The plan's daily time: the learner's, else the recommendation. */
  minutes: number;
  /**
   * When the target is likely reached with `minutes`; null: not within the horizon (or, for
   * 'usualLearner', not estimated). Dates only: the forecasts behind them are simulated only as
   * far as these need; the outlook simulates the whole horizon when it shows other targets.
   */
  reached: DayRange | null;
  /** Whether more daily time would reach it meaningfully sooner. */
  moreTimeHelps: boolean;
  /** For 'usualLearner': the plan of a learner with usual memory (same words and library). */
  typical: AlternativePlan | null;
  /** Today's reviews, for saying what the rest of the library takes (when that is a cause). */
  reviews: ReviewLoad;
  /**
   * Only with a fixed deadline (the learner gave a day): whether the target is likely held on
   * it at `minutes`, why not and what would work. Nothing about deadlines is worked out without.
   */
  deadline: (DeadlineCheck & { beforeEarliest: boolean }) | null;
  /**
   * An all-word plan (P4b, target 1): its milestones at the plan's time, the efficient and the
   * faster-progress paces. `reached` is then when all words are likely complete.
   */
  allWords?: AllWordDetails;
};

/** When each milestone is likely reached at a daily time (null: not within the year). */
export type Milestones = {
  /** Every word studied once. */
  firstLearning: DayRange | null;
  /** 90% and 95% memorized and held (not a brief touch). */
  held90: DayRange | null;
  held95: DayRange | null;
  /** Every word memorized once and at least 95% now: the goal's completion. */
  all: DayRange | null;
};

export type Pace = {
  minutes: number;
  /**
   * What the screens show: reconciled with every longer daily time (`reconcileMilestones`), so
   * more time never shows a later date.
   */
  milestones: Milestones;
  /** This time's own simulation, before reconciling (kept for checks and comparisons). */
  simulated?: Milestones;
};

export type AllWordDetails = {
  /**
   * 'typical': a short record that looks worse than usual: every date is a typical learner's
   * (provisional), at every daily time alike.
   */
  basis: 'own' | 'typical';
  /** The shortest daily time that completes all words in about the same period; null: none in a year. */
  efficient: Pace | null;
  /** The plan's own time. */
  chosen: Pace;
  /**
   * A longer time, only when it reliably brings 90% or 95% meaningfully sooner than the
   * efficient plan (all words take about as long either way).
   */
  faster: Pace | null;
};

/** Why the plan takes as long as it does (worked out after the plan, on request). */
export type PlanExplanation = {
  /** What holds it back, most first ('consolidation' alone when nothing else does). */
  limits: LimitingFactor[];
  /**
   * When a provisional record looks much worse than usual: a learner with usual memory's plan,
   * for comparison (not this learner's date).
   */
  typical: AlternativePlan | null;
  /**
   * Only when a reliable record shows much more forgetting and the desired recall is the
   * standard 90%: the plan with 95% desired recall (Settings' memory target; reviews come back
   * sooner), when it gets there meaningfully sooner (or at all, when this plan doesn't).
   */
  reviewSooner: AlternativePlan | null;
};

/** The rest of the library's reviews count as a cause when they take this share of the day. */
export const WORKLOAD_SHARE = 0.3;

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

/** The plan: recommended daily time, the date at the plan's time, whether more time helps. */
export async function planMemorization(
  input: PlanInput,
  simulate: Simulate,
): Promise<MemorizationPlan> {
  return (await solve(input, simulate)).plan;
}

/**
 * Why the plan takes as long as it does, and the second opinions worth offering. Asked for
 * after the plan is shown: with the same cache, the plan's own simulations are reused.
 */
export async function explainPlan(input: PlanInput, simulate: Simulate): Promise<PlanExplanation> {
  const { plan, forecast, compared, tools } = await solve(input, simulate);
  const { base, target, confidence } = input;
  const { reached, reference, recommendFor, forecastAt, sim } = tools;
  if (plan.recommendation === 'usualLearner') {
    return { limits: ['confidence'], typical: plan.typical, reviewSooner: null };
  }

  // Causes, each removed in turn and kept if that makes a meaningful difference.
  const found: [LimitingFactor, MemorizationForecast][] = [];
  if (plan.moreTimeHelps) found.push(['time', compared]);
  const odds = base.recallOdds ?? 1;
  const usualMemory = { recallOdds: 1 };
  const hasWorkload = base.otherOverdue > 0 || base.otherAnswers.some((n) => n > 0);
  const free = { otherAnswers: [], otherOverdue: 0 };
  // (With no date even with unlimited time: compared by words memorized in four months.)
  const counterfactual = (over: Over) =>
    plan.earliest
      ? reference({ ...over, minutesPerDay: plan.minutes })
      : sim({ ...over, minutesPerDay: plan.minutes }, SHORT_HORIZON);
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

  let typical: AlternativePlan | null = null;
  if (limits.includes('confidence')) {
    const usual = await recommendFor(usualMemory);
    if (usual.kind === 'efficient') {
      typical = {
        minutes: usual.minutes,
        reached: reached(await forecastAt(usualMemory, usual.minutes, usual.seen)),
      };
    }
  }

  // Much more forgetting, reliably: would reviews coming back sooner (95% desired recall) get
  // there sooner? A daily time is searched for only when it gets there at all.
  let reviewSooner: AlternativePlan | null = null;
  if (limits.includes('recall') && base.retention < HIGH_DESIRED_RECALL) {
    const often = { retention: HIGH_DESIRED_RECALL };
    const oftenPlan = await recommendFor(often);
    if (oftenPlan.kind === 'efficient') {
      const when = reached(await forecastAt(often, oftenPlan.minutes, oftenPlan.seen));
      const mine = plan.reached;
      const sooner =
        when !== null &&
        (mine === null || daysBetween(when.likely, mine.likely) > toleranceFor(forecast, target));
      if (sooner) reviewSooner = { minutes: oftenPlan.minutes, reached: when };
    }
  }
  return { limits, typical, reviewSooner };
}

/** The plan and what it was worked out from (shared by the plan and its explanation). */
async function solve(input: PlanInput, simulate: Simulate) {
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
  /** With no daily limit: four months first, then the whole horizon if not reached within. */
  const unlimitedFor = async (over: Over) => {
    const short = await sim(
      { ...over, minutesPerDay: null },
      Math.min(SHORT_HORIZON, base.horizon),
    );
    const whole =
      reached(short)?.late || base.horizon <= SHORT_HORIZON
        ? short
        : await sim({ ...over, minutesPerDay: null }, base.horizon);
    return { short, whole };
  };
  /**
   * The recommendation with `over` (the plan's library and memory): the smallest time near the
   * longest session when that gets there; else a routine. With what it was compared with and
   * the forecasts simulated on the way.
   */
  const recommendFor = async (over: Over) => {
    const unlimited = await unlimitedFor(over);
    const seen = new Map<number, MemorizationForecast>();
    const routine = (longest: MemorizationForecast | null) => ({
      kind: 'routine' as const,
      minutes: routineMinutes(unlimited.short),
      unlimited,
      compared: longest ?? unlimited.short,
      seen,
    });
    // More time is never worse, so with no date even unlimited, no session gets there.
    if (!reached(unlimited.whole)) return routine(null);
    const longest = await reference({ ...over, minutesPerDay: LONGEST });
    if (!reached(longest)) return routine(longest);
    seen.set(LONGEST, longest);
    // Binary search: more time is (almost) never worse; the longest is near itself.
    let low = 0;
    let high = PLAN_MINUTES.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      const forecast = await sim(
        { ...over, minutesPerDay: PLAN_MINUTES[mid] },
        comparisonHorizon(longest, target),
      );
      seen.set(PLAN_MINUTES[mid], forecast);
      if (isNear(forecast, longest, target)) high = mid;
      else low = mid + 1;
    }
    return {
      kind: 'efficient' as const,
      minutes: PLAN_MINUTES[high],
      unlimited,
      compared: longest,
      seen,
    };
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
  const tools = { reached, reference, recommendFor, forecastAt, sim };
  /** The deadline check at the plan's time (the cache reuses the same simulations). */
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
  const unlimitedShort = await sim({ minutesPerDay: null }, Math.min(SHORT_HORIZON, base.horizon));

  if (confidence === 'provisional' && odds < 1 && !reached(unlimitedShort)) {
    const usualMemory = { recallOdds: 1 };
    const usual = await recommendFor(usualMemory);
    const typical = {
      minutes: usual.minutes,
      reached:
        usual.kind === 'efficient'
          ? reached(await forecastAt(usualMemory, usual.minutes, usual.seen))
          : null,
    };
    const minutes = input.minutes ?? usual.minutes;
    const plan: MemorizationPlan = {
      target,
      totalWords: unlimitedShort.totalWords,
      earliest: null,
      recommendation: 'usualLearner',
      recommendedMinutes: usual.minutes,
      minutes,
      reached: null,
      moreTimeHelps: false,
      typical,
      reviews: reviewLoad(base, minutes),
      deadline: await deadlineFor(minutes, null),
    };
    return { plan, forecast: unlimitedShort, compared: unlimitedShort, tools };
  }

  const own = await recommendFor({});
  const earliest = reached(own.unlimited.whole);
  const minutes = input.minutes ?? own.minutes;
  // No date even with unlimited time: none at any time (compared by words in four months).
  const forecast = earliest
    ? await forecastAt({}, minutes, own.seen)
    : await sim({ minutesPerDay: minutes }, Math.min(SHORT_HORIZON, base.horizon));
  // Efficient: compared with the longest session (no choice gives more). A routine: more time
  // helps only when unlimited time gets there at all (beyond what the sessions offer).
  const moreTimeHelps =
    own.kind === 'efficient' ? !isNear(forecast, own.compared, target) : earliest !== null;
  const plan: MemorizationPlan = {
    target,
    totalWords: forecast.totalWords,
    earliest,
    recommendation: own.kind,
    recommendedMinutes: own.minutes,
    minutes,
    reached: reached(forecast),
    moreTimeHelps,
    typical: null,
    reviews: reviewLoad(base, minutes),
    deadline: await deadlineFor(minutes, earliest),
  };
  return {
    plan,
    forecast,
    compared: own.kind === 'efficient' ? own.compared : own.unlimited.whole,
    tools,
  };
}

/**
 * A routine's daily time: what a typical day of reviews and new words takes with no daily limit
 * (the median day of the first four weeks, in the median run), as the next choice up, at most
 * the longest session.
 */
function routineMinutes(unlimited: MemorizationForecast): number {
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)] ?? 0;
  };
  const days = Math.min(ROUTINE_DAYS, unlimited.horizon);
  const typicalDay = median(
    unlimited.runs.map((run) => median(Array.from(run.minutes.subarray(0, days)))),
  );
  return PLAN_MINUTES.find((m) => m >= typicalDay) ?? LONGEST;
}

/** Today's reviews: the goal's due words, the rest of the library's answers and their share. */
export function reviewLoad(base: MemorizationInput, minutes: number): ReviewLoad {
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
