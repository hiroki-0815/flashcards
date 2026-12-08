// Memorization forecast timings for 100, 1,000 and 5,000-card libraries (M1/M5 performance).
// Runs only on request: `BENCH=1 pnpm jest src/features/goals/memorization.bench`. Timings
// depend on the machine; iPhone timings are recorded in M5 (docs/development-plan.md).
import { review, type Progress } from '@/features/study/scheduler';

import { forecastMemorization, otherReviewLoad } from './memorization';

const run = process.env.BENCH ? test : test.skip;
const NOW = new Date(2026, 11, 7, 8, 0);
const PACE = { secondsPerAnswer: 8, answersPerNewCard: 3 };

/** A started card with a realistic history: answered `n` times "Good", the last `ago` days ago. */
function studied(n: number, ago: number): Progress {
  let at = new Date(NOW.getTime() - (ago + 60) * 86_400_000);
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

run('timings', () => {
  const lines: string[] = [];
  for (const size of [100, 1000, 5000]) {
    const library = Array.from({ length: size }, (_, k) =>
      k % 3 === 0 ? null : studied(2 + (k % 6), k % 20),
    );
    const started = library.filter((p): p is Progress => p !== null);
    const notStarted = library.length - started.length;
    // Goal: the whole library; and a 100-word goal within it.
    for (const goalSize of size === 100 ? [100] : [100, size]) {
      const goalStarted = started.slice(0, Math.round((goalSize * 2) / 3));
      const goalNew = goalSize - goalStarted.length;
      const others = started.slice(goalStarted.length);
      let t = performance.now();
      const load = otherReviewLoad(others, NOW, 365, 0.9, PACE);
      const loadMs = performance.now() - t;
      t = performance.now();
      forecastMemorization({
        now: NOW,
        goalStarted,
        goalNotStarted: Math.min(goalNew, notStarted + goalNew),
        ...load,
        answeredToday: 0,
        minutesPerDay: 20,
        pace: PACE,
        retention: 0.9,
        newWords: { kind: 'ownPace' },
        horizon: 365,
      });
      lines.push(
        `library ${size}, goal ${goalSize}: library load ${loadMs.toFixed(0)} ms, forecast ${(performance.now() - t).toFixed(0)} ms`,
      );
    }
  }
  console.log(lines.join('\n'));
});
