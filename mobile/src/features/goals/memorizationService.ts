// Memorization plans (P2), forecasts and deadline checks for a goal (M2): reads the goal's cards, the rest
// of the library, the learner's pace and answers from the database, and hands them to the pure
// engine (memorization.ts, deadline.ts). Saves nothing. Results are reused while nothing they
// depend on changed (forecastCache.ts), and a check no longer wanted can be cancelled.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { getDesiredRetention } from '@/features/settings/settingsService';
import { startOfLocalDay } from '@/features/study/queue';
import type { Progress } from '@/features/study/scheduler';

import { allWordPlanner, planAllWords } from './allWordPlan';
import type { AllWordsPlanner } from './allWordsPlan';
import { checkDeadline, type DeadlineCheck } from './deadline';
import { MAX_GOAL_DAYS } from './feasibility';
import { createForecastCache, forecastKey, progressKey, type ForecastCache } from './forecastCache';
import { toDayKey, type DayKey } from './goalPlan';
import {
  listAnswersSince,
  listAnswerStages,
  listReviewHistory,
  listStartedProgress,
} from './goalRepository';
import { goalCards, type GoalCards } from './goalService';
import { memorizedOnce } from './memorizedOnce';
import { allWordOutlook, buildOutlook, type Outlook } from './memorizationOutlook';
import {
  explainPlan,
  WORKLOAD_SHARE,
  planMemorization,
  type MemorizationPlan,
  type PlanExplanation,
  type PlanInput,
} from './memorizationPlan';
import {
  otherReviewLoad,
  calibrate,
  type Calibration,
  type MemorizationForecast,
  type MemorizationInput,
  type NewWordRule,
  type Target,
} from './memorization';
import { learnerPace } from './workloadService';

/** How far back answers tell how well the learner recalls (calibration). */
const HISTORY_DAYS = 365;

/** Shared by every screen: the same goal on the same day is simulated once. */
const sharedCache = createForecastCache();

/**
 * The rest of the library's review load, by day: the slowest part of gathering (a whole
 * library's reviews simulated), so the last one is kept while its cards and settings are the same.
 */
let lastLoad: { key: string; load: ReturnType<typeof otherReviewLoad> } | null = null;
function libraryLoad(
  others: Progress[],
  now: Date,
  retention: number,
  pace: MemorizationInput['pace'],
) {
  const key = JSON.stringify([toDayKey(now), retention, pace, progressKey(others)]);
  if (lastLoad?.key !== key) {
    lastLoad = { key, load: otherReviewLoad(others, now, MAX_GOAL_DAYS, retention, pace) };
  }
  return lastLoad.load;
}

export type MemorizationGoal = GoalCards & { minutesPerDay: number | null };

/**
 * Everything the engine needs for a goal (saved or not), read now: its started words' progress,
 * how many are new, every other started card's reviews (they share the day), today's answers
 * so far, the learner's pace, memory target and calibration.
 */
export function memorizationInput(
  db: Db,
  language: LearningLanguage,
  goal: MemorizationGoal,
  now: Date = new Date(),
  newWords: NewWordRule = { kind: 'ownPace' },
): MemorizationInput {
  return gather(db, language, goal, now, newWords).input;
}

function gather(
  db: Db,
  language: LearningLanguage,
  goal: MemorizationGoal,
  now: Date,
  newWords: NewWordRule,
): { input: MemorizationInput; calibration: Calibration } {
  const rows = goalCards(db, language, goal);
  const inGoal = new Set(rows.map((row) => row.card.id));
  const goalStarted: Progress[] = [];
  const goalStartedMemorizedOnce: boolean[] = [];
  const others: Progress[] = [];
  const started = listStartedProgress(db, language);
  // Memorized at least once: the same check as completion (completionService), from the history.
  const once = memorizedOnce(listAnswerStages(db, language), started);
  for (const { cardId, updatedAt: _updatedAt, ...progress } of started) {
    if (inGoal.has(cardId)) {
      goalStarted.push(progress);
      goalStartedMemorizedOnce.push(once.has(cardId));
    } else others.push(progress);
  }
  const retention = getDesiredRetention(db);
  const pace = learnerPace(db, language, now);
  const since = new Date(now.getTime() - HISTORY_DAYS * 86_400_000);
  const calibration = calibrate(listReviewHistory(db, language, since));
  const input: MemorizationInput = {
    now,
    goalStarted,
    goalStartedMemorizedOnce,
    goalNotStarted: rows.filter((row) => row.state === 0).length,
    ...libraryLoad(others, now, retention, pace),
    answeredToday: listAnswersSince(db, language, startOfLocalDay(now)).length,
    minutesPerDay: goal.minutesPerDay,
    pace,
    retention,
    newWords,
    horizon: MAX_GOAL_DAYS,
    recallOdds: calibration.odds,
  };
  return { input, calibration };
}

export type ForecastOptions = {
  now?: Date;
  /** Cancels the simulation (throws `ForecastCancelled`). */
  signal?: AbortSignal;
  /** All-word plans: told which daily time is being worked out (calculation feedback). */
  onStep?: (minutes: number | null) => void;
  /** Defaults to the app-wide cache. */
  cache?: ForecastCache;
};

/** When the goal's words will be memorized at its daily time, new words as they fit. */
export function forecastGoalMemorization(
  db: Db,
  language: LearningLanguage,
  goal: MemorizationGoal,
  options: ForecastOptions = {},
): Promise<MemorizationForecast> {
  const { now = new Date(), signal, cache = sharedCache } = options;
  return cache.forecast(memorizationInput(db, language, goal, now), signal);
}

/** Whether the goal's target is likely memorized and held on `deadline`, and what else would work. */
export function checkGoalDeadline(
  db: Db,
  language: LearningLanguage,
  goal: MemorizationGoal & { deadline: DayKey },
  target: Target,
  options: ForecastOptions = {},
): Promise<DeadlineCheck> {
  const { now = new Date(), signal, cache = sharedCache } = options;
  return checkDeadline(
    { base: memorizationInput(db, language, goal, now), deadline: goal.deadline, target },
    (input) => cache.forecast(input, signal),
  );
}

/**
 * What the screens show for a goal (saved or being planned): when `target` of its words is
 * likely memorized at its daily time and, with a deadline, whether that day works and what
 * else would. The forecast follows the plan the deadline check chose (new words spread before
 * the day), or a saved goal's own rule (what Today runs); without a deadline, new words start
 * as they fit.
 */
export async function goalOutlook(
  db: Db,
  language: LearningLanguage,
  goal: MemorizationGoal & {
    deadline: DayKey | null;
    newWords?: NewWordRule | null;
    /** An all-word goal (P4b): read from the same plan as the coach's. */
    allWords?: boolean;
  },
  target: Target,
  options: ForecastOptions = {},
): Promise<Outlook> {
  const { now = new Date(), signal, cache = sharedCache } = options;
  if (goal.allWords) {
    const today = toDayKey(now);
    const { plan, confidence } = await memorizationPlanResult(
      db,
      language,
      {
        scopes: goal.scopes,
        words: goal.words,
        minutesPerDay: goal.minutesPerDay,
        // A deadline already past is not judged again (the goal keeps going: P4b).
        deadline: goal.deadline && goal.deadline >= today ? goal.deadline : null,
      },
      1,
      { now, signal },
    );
    return allWordOutlook(plan, confidence, today);
  }
  const { input, calibration } = gather(db, language, goal, now, {
    kind: 'ownPace',
  });
  const simulate = (i: MemorizationInput) => cache.forecast(i, signal);
  // A day already past has nothing left to judge (the goal has ended).
  const check =
    goal.deadline && goal.deadline >= toDayKey(now)
      ? await checkDeadline(
          { base: input, deadline: goal.deadline, target, newWords: goal.newWords ?? undefined },
          simulate,
        )
      : null;
  const newWords = check?.estimable ? check.newWords : input.newWords;
  const forecast = await simulate({ ...input, newWords });
  return buildOutlook({ forecast, check, target, confidence: calibration.confidence });
}

export type PlanRequest = GoalCards & {
  /** The learner's daily time, or null: recommend one. */
  minutesPerDay: number | null;
  /** A fixed deadline, only when the learner gives one. */
  deadline?: DayKey | null;
  /** Look for fewer words that fit the deadline (once the day and time can't change). */
  offerFewerWords?: boolean;
};

/**
 * The plan for a set of words (P2): the recommended daily time, when the target is likely
 * memorized, whether more time would help and what holds it back; with a deadline, whether that
 * day works. The one source for the coach, the plan card and the goal's screens.
 */
export function memorizationPlan(
  db: Db,
  language: LearningLanguage,
  request: PlanRequest,
  target: Target,
  options: ForecastOptions = {},
): Promise<MemorizationPlan> {
  return memorizationPlanResult(db, language, request, target, options).then((r) => r.plan);
}

/** The plan's input, as the plan and its explanation both read it. */
function planInputOf(
  db: Db,
  language: LearningLanguage,
  request: PlanRequest,
  target: Target,
  now: Date,
): PlanInput {
  const { input, calibration } = gather(db, language, request, now, { kind: 'ownPace' });
  return {
    base: input,
    target,
    minutes: request.minutesPerDay,
    confidence: calibration.confidence,
    deadline: request.deadline ?? null,
    offerFewerWords: request.offerFewerWords,
  };
}

/**
 * All-word planners, by input (the same words, library and moment): what one simulated is
 * reused by the next request (another daily time, a deadline, the goal screen after saving).
 */
const planners = new Map<string, { planner: AllWordsPlanner; basis: 'own' | 'typical' }>();
const KEPT_PLANNERS = 4;

function plannerFor(input: MemorizationInput, confidence: Calibration['confidence']) {
  // The daily time and new-word rule are the planner's own choices, not part of its identity.
  const key = `${confidence}:${forecastKey({ ...input, minutesPerDay: null })}`;
  let found = planners.get(key);
  if (found) planners.delete(key);
  else found = allWordPlanner(input, confidence);
  planners.set(key, found); // most recent last
  while (planners.size > KEPT_PLANNERS) planners.delete(planners.keys().next().value!);
  return found;
}

/** The plan, and how far its forecast is the learner's own (provisional until enough history). */
export async function memorizationPlanResult(
  db: Db,
  language: LearningLanguage,
  request: PlanRequest,
  target: Target,
  options: ForecastOptions = {},
): Promise<{ plan: MemorizationPlan; confidence: Calibration['confidence'] }> {
  const { now = new Date(), signal, cache = sharedCache } = options;
  if (target === 1) {
    // All words (P4b): the all-word planner, the one source for every screen.
    const { input, calibration } = gather(db, language, request, now, { kind: 'ownPace' });
    const { planner, basis } = plannerFor(input, calibration.confidence);
    planner.signal = signal;
    planner.onStep = options.onStep;
    const plan = await planAllWords(planner, basis, input, {
      minutes: request.minutesPerDay,
      deadline: request.deadline ?? null,
    });
    return { plan, confidence: calibration.confidence };
  }
  const input = planInputOf(db, language, request, target, now);
  const plan = await planMemorization(input, (i) => cache.forecast(i, signal));
  return { plan, confidence: input.confidence };
}

/**
 * Why the plan takes as long as it does (asked for after the plan is shown: with the same
 * request and moment, the plan's simulations are reused from the cache).
 */
export function explainMemorizationPlan(
  db: Db,
  language: LearningLanguage,
  request: PlanRequest,
  target: Target,
  options: ForecastOptions = {},
): Promise<PlanExplanation> {
  const { now = new Date(), signal, cache = sharedCache } = options;
  if (target === 1) return explainAllWords(db, language, request, options);
  return explainPlan(planInputOf(db, language, request, target, now), (i) =>
    cache.forecast(i, signal),
  );
}

/**
 * Why an all-word plan takes as long as it does: more time when the faster-progress plan helps,
 * the rest of the library when its reviews take much of the day, else memory needs elapsed days.
 */
async function explainAllWords(
  db: Db,
  language: LearningLanguage,
  request: PlanRequest,
  options: ForecastOptions,
): Promise<PlanExplanation> {
  const { plan } = await memorizationPlanResult(db, language, request, 1, options);
  const limits: PlanExplanation['limits'] = [];
  if (plan.moreTimeHelps) limits.push('time');
  if (plan.reviews.otherShareToday >= WORKLOAD_SHARE) limits.push('workload');
  if (plan.allWords?.basis === 'typical') limits.push('confidence');
  if (limits.length === 0) limits.push('consolidation');
  return { limits, typical: null, reviewSooner: null };
}
