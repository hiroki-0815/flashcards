// Development only: forecast timings on the phone itself (M1/M5). Synthetic libraries with
// realistic histories (built through the real scheduler), the memorization forecast run as the
// app will run it (in pieces), and how long the UI was frozen meanwhile. Pure apart from timing.
import { review, type Progress } from '@/features/study/scheduler';

import { checkDeadline } from './deadline';
import { createForecastCache } from './forecastCache';
import { addDays, toDayKey } from './goalPlan';
import { planMemorization, PLAN_MINUTES } from './memorizationPlan';
import {
  forecastMemorizationAsync,
  otherReviewLoad,
  reachedRange,
  type MemorizationInput,
} from './memorization';

const PACE = { secondsPerAnswer: 8, answersPerNewCard: 3 };

/** A studied card: `n` answers (every fifth forgotten), the last about `ago` days before `now`. */
function studied(now: Date, n: number, ago: number): Progress {
  let at = new Date(now.getTime() - (ago + 60) * 86_400_000);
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
  }
  return p;
}

export type TimingCase = { library: number; goal: number };
export const TIMING_CASES: TimingCase[] = [
  { library: 100, goal: 100 },
  { library: 1000, goal: 100 },
  { library: 1000, goal: 1000 },
  { library: 5000, goal: 100 },
  { library: 5000, goal: 5000 },
];

export type TimingResult = TimingCase & {
  /** Building the library's review load (once per library and day). */
  loadMs: number;
  /** The forecast, start to end (with pauses for the UI). */
  totalMs: number;
  /** The longest the UI went without a frame meanwhile. */
  longestFreezeMs: number;
  /** The 90% target's likely day (to see it is a real forecast). */
  likely: string | null;
  /** A deadline check a month ahead (unlikely: every alternative simulated), start to end. */
  checkMs: number;
  /** How many simulations that check ran (repeats reused). */
  checkSimulations: number;
  /** The same check again (every result reused). */
  repeatMs: number;
  /** The longest the UI went without a frame during the check. */
  checkFreezeMs: number;
  /** The planning flow (P2): the recommendation for the goal's words, start to end. */
  planMs: number;
  /** How many simulations it ran. */
  planSimulations: number;
  /** The longest the UI went without a frame during it. */
  planFreezeMs: number;
  /** The recommended daily time (to see it is a real plan). */
  planMinutes: number;
  /** The learner then picks one choice less: the plan again (the search reused). */
  adjustMs: number;
  /** The outlook for the chosen time (the whole horizon: other targets, first learning). */
  outlookMs: number;
  /** A short record of almost all "Again" (provisional): its plan, start to end. */
  provisionalMs: number;
};

/** Runs one case; `frameGaps` reports the longest time between UI frames while it ran. */
export async function timeCase(
  c: TimingCase,
  frameGaps: { start: () => void; stop: () => number },
): Promise<TimingResult> {
  const now = new Date();
  const library = Array.from({ length: c.library }, (_, k) =>
    k % 3 === 0 ? null : studied(now, 2 + (k % 6), k % 20),
  );
  const started = library.filter((p): p is Progress => p !== null);
  const goalStarted = started.slice(0, Math.round((c.goal * 2) / 3));
  const goalNotStarted = c.goal - goalStarted.length;
  const others = started.slice(goalStarted.length);
  // Let the UI draw before measuring.
  await new Promise((resolve) => setTimeout(resolve, 50));
  frameGaps.start();
  let t = Date.now();
  const load = otherReviewLoad(others, now, 365, 0.9, PACE);
  const loadMs = Date.now() - t;
  const input: MemorizationInput = {
    now,
    goalStarted,
    goalNotStarted,
    ...load,
    answeredToday: 0,
    minutesPerDay: 20,
    pace: PACE,
    retention: 0.9,
    newWords: { kind: 'ownPace' },
    horizon: 365,
  };
  t = Date.now();
  const forecast = await forecastMemorizationAsync(input);
  const totalMs = Date.now() - t;
  const longestFreezeMs = frameGaps.stop();

  const cache = createForecastCache();
  const deadline = { base: input, deadline: addDays(toDayKey(now), 30), target: 0.9 as const };
  frameGaps.start();
  t = Date.now();
  await checkDeadline(deadline, (i) => cache.forecast(i));
  const checkMs = Date.now() - t;
  const checkFreezeMs = frameGaps.stop();
  const checkSimulations = cache.simulations();
  t = Date.now();
  await checkDeadline(deadline, (i) => cache.forecast(i));
  const repeatMs = Date.now() - t;

  // The planning flow, as the coach will run it: recommend, adjust, then the outlook.
  const planCache = createForecastCache();
  const simulate = (i: MemorizationInput) => planCache.forecast(i);
  const request = { base: input, target: 0.9 as const, confidence: 'personal' as const };
  frameGaps.start();
  t = Date.now();
  const planned = await planMemorization({ ...request, minutes: null }, simulate);
  const planMs = Date.now() - t;
  const planFreezeMs = frameGaps.stop();
  const planSimulations = planCache.simulations();
  t = Date.now();
  const less = PLAN_MINUTES[Math.max(0, PLAN_MINUTES.indexOf(planned.minutes) - 1)];
  await planMemorization({ ...request, minutes: less }, simulate);
  const adjustMs = Date.now() - t;
  t = Date.now();
  await simulate({ ...input, minutesPerDay: less });
  const outlookMs = Date.now() - t;
  t = Date.now();
  await planMemorization(
    { ...request, base: { ...input, recallOdds: 0.36 }, confidence: 'provisional', minutes: null },
    (i) => createForecastCache().forecast(i),
  );
  const provisionalMs = Date.now() - t;
  return {
    ...c,
    loadMs,
    totalMs,
    longestFreezeMs,
    likely: reachedRange(forecast, 0.9)?.likely ?? null,
    checkMs,
    checkSimulations,
    repeatMs,
    checkFreezeMs,
    planMs,
    planSimulations,
    planFreezeMs,
    planMinutes: planned.minutes,
    adjustMs,
    outlookMs,
    provisionalMs,
  };
}
