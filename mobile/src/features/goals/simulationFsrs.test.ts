// The simulation gives the same forecast with the lean FSRS copy as with the library (P4b,
// 2026-12-10): every run, day by day, for new and studied words, forgetful and strong learners,
// different desired recall, a deadline spread and a busy library. Only speed may differ.
import { review, type Progress } from '@/features/study/scheduler';

import {
  forecastMemorization,
  getSimulationFsrs,
  setSimulationFsrs,
  type MemorizationInput,
} from './memorization';

const NOW = new Date(2026, 11, 9, 8, 0);
const DAY = 86_400_000;

function studied(n: number, ago: number): Progress {
  let at = new Date(NOW.getTime() - (ago + 60) * DAY);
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

const base = (over: Partial<MemorizationInput>): MemorizationInput => ({
  now: NOW,
  goalStarted: Array.from({ length: 40 }, (_, k) => studied(2 + (k % 7), k % 25)),
  goalNotStarted: 120,
  otherAnswers: new Array(260).fill(15),
  otherOverdue: 5,
  answeredToday: 3,
  minutesPerDay: 15,
  pace: { secondsPerAnswer: 8, answersPerNewCard: 3 },
  retention: 0.9,
  newWords: { kind: 'ownPace' },
  horizon: 200,
  runs: 6,
  seed: 4,
  ...over,
});

afterEach(() => setSimulationFsrs('lean'));

test('the lean path is the default (adopted after the iPhone measurement, 2026-12-10)', () => {
  expect(getSimulationFsrs()).toBe('lean');
});

test.each([
  ['an ordinary learner', {}],
  ['a forgetful learner', { recallOdds: 0.4 }],
  ['a strong learner at 30 min', { recallOdds: 1.6, minutesPerDay: 30 }],
  ['higher desired recall', { retention: 0.95 }],
  ['lower desired recall', { retention: 0.8 }],
  ['a deadline spread', { newWords: { kind: 'by' as const, lastNewDay: '2027-02-07' } }],
  [
    'a busy library and no daily limit',
    { otherAnswers: new Array(260).fill(120), minutesPerDay: null },
  ],
])('%s: the same forecast with the lean FSRS path', (_, over) => {
  const input = base(over);
  setSimulationFsrs('library');
  const library = forecastMemorization(input);
  setSimulationFsrs('lean');
  const lean = forecastMemorization(input);
  expect(lean).toEqual(library);
});
