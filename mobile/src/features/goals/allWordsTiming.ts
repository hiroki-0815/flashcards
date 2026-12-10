// Development only: the all-word planning flow (P4b) timed on the phone, end to end as the coach
// runs it: the recommendation (every forecast it needs, adaptive runs and days), one shorter
// time (the learner has less time), a deadline check, and the same recommendation again (all
// reused), with how long the UI went without a frame. Synthetic decks inside a library of
// studied words. Pure apart from timing.
import { review, type Progress } from '@/features/study/scheduler';

import { AllWordsPlanner, ALL_WORD_MINUTES } from './allWordsPlan';
import {
  getSimulationFsrs,
  otherReviewLoad,
  setSimulationFsrs,
  type MemorizationInput,
} from './memorization';

const PACE = { secondsPerAnswer: 8, answersPerNewCard: 3 };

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

export type AllWordsCase = { label: string; words: number; studiedShare: number; library: number };
export const ALL_WORD_CASES: AllWordsCase[] = [
  { label: '300 new', words: 300, studiedShare: 0, library: 500 },
  { label: '1,210 new', words: 1210, studiedShare: 0, library: 500 },
  { label: '2,000 new', words: 2000, studiedShare: 0, library: 500 },
  { label: '1,210, 40% studied', words: 1210, studiedShare: 0.4, library: 500 },
];

export type AllWordsTiming = {
  label: string;
  /** Which FSRS code the simulation used. */
  fsrs: 'library' | 'lean';
  /** The recommendation, start to end. */
  recommendMs: number;
  recommendFreezeMs: number;
  /** Recommended minutes (null: not even an hour finishes within a year) and its period. */
  minutes: number | null;
  likely: number | null;
  late: number | null;
  /** Work: daily times simulated, runs and run-days simulated. */
  forecasts: number;
  runs: number;
  runDays: number;
  /** One shorter time than recommended (less time), its period. */
  lessMs: number;
  /** A deadline at the late day, verdict and time. */
  deadlineMs: number;
  deadlineVerdict: string;
  /** The recommendation again (everything reused). */
  repeatMs: number;
};

export async function timeAllWords(
  c: AllWordsCase,
  frameGaps: { start: () => void; stop: () => number },
  signal?: AbortSignal,
  fsrs: 'library' | 'lean' = 'library',
  /** The moment planned from (the clock unless a test fixes it). */
  now = new Date(),
): Promise<AllWordsTiming> {
  const previous = getSimulationFsrs();
  setSimulationFsrs(fsrs);
  try {
    return await timed(c, frameGaps, fsrs, now, signal);
  } finally {
    setSimulationFsrs(previous);
  }
}

async function timed(
  c: AllWordsCase,
  frameGaps: { start: () => void; stop: () => number },
  fsrs: 'library' | 'lean',
  now: Date,
  signal?: AbortSignal,
): Promise<AllWordsTiming> {
  const others = Array.from({ length: c.library }, (_, k) => studied(now, 2 + (k % 6), k % 20));
  const studiedCount = Math.round(c.words * c.studiedShare);
  const goalStarted = Array.from({ length: studiedCount }, (_, k) =>
    studied(now, 2 + (k % 7), k % 25),
  );
  const input: MemorizationInput = {
    now,
    goalStarted,
    goalNotStarted: c.words - studiedCount,
    ...otherReviewLoad(others, now, 365, 0.9, PACE),
    answeredToday: 0,
    minutesPerDay: null,
    pace: PACE,
    retention: 0.9,
    newWords: { kind: 'ownPace' },
    horizon: 365,
  };
  await new Promise((resolve) => setTimeout(resolve, 50));
  const planner = new AllWordsPlanner(input, signal);
  frameGaps.start();
  let t = Date.now();
  const recommended = await planner.recommend();
  const recommendMs = Date.now() - t;
  const recommendFreezeMs = frameGaps.stop();
  const work = { ...planner.work };

  const minutes = recommended?.minutes ?? null;
  const shorter = minutes === null ? null : ALL_WORD_MINUTES.filter((m) => m < minutes).at(-1);
  t = Date.now();
  if (shorter) await planner.period(shorter);
  const lessMs = Date.now() - t;

  const late = recommended?.answer.period.late ?? null;
  t = Date.now();
  const deadline =
    minutes !== null && late !== null
      ? await planner.deadline(minutes, late, { kind: 'ownPace' })
      : null;
  const deadlineMs = Date.now() - t;

  t = Date.now();
  await planner.recommend();
  const repeatMs = Date.now() - t;
  return {
    label: c.label,
    fsrs,
    recommendMs,
    recommendFreezeMs,
    minutes,
    likely: recommended?.answer.period.likely ?? null,
    late,
    forecasts: work.forecasts,
    runs: work.runsSimulated,
    runDays: work.daysSimulated,
    lessMs,
    deadlineMs,
    deadlineVerdict: deadline?.verdict ?? 'none',
    repeatMs,
  };
}
