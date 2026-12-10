// The all-word recommendation (P4b, approved 2026-12-10): the shortest daily time not reliably
// worse than the hour (within 15% plus the comparison's error), stable across planning moments
// (a wrong verdict may move it one step, never more: the iPhone showed 15 then 45 min minutes
// apart under a binary search), and cached for the conversation.
import { ALL_WORD_MINUTES, AllWordsPlanner } from './allWordsPlan';
import type { MemorizationInput } from './memorization';
import { NEAR_SHARE } from './memorizationPlan';

const input = (now: Date): MemorizationInput => ({
  now,
  goalStarted: [],
  goalNotStarted: 150,
  otherAnswers: new Array(400).fill(30),
  otherOverdue: 0,
  answeredToday: 0,
  minutesPerDay: null,
  pace: { secondsPerAnswer: 8, answersPerNewCard: 3 },
  retention: 0.9,
  newWords: { kind: 'ownPace' },
  horizon: 365,
});
const noPause = () => Promise.resolve();

test('picks at different planning moments are at most one step apart', async () => {
  const picks: number[] = [];
  for (const minute of [0, 17, 41]) {
    const r = await new AllWordsPlanner(
      input(new Date(2026, 11, 10, 21, minute)),
      undefined,
      noPause,
    ).recommend();
    expect(r).not.toBeNull();
    picks.push(ALL_WORD_MINUTES.indexOf(r!.minutes as (typeof ALL_WORD_MINUTES)[number]));
  }
  expect(Math.max(...picks) - Math.min(...picks)).toBeLessThanOrEqual(1);
}, 120_000);

test('the recommended time finishes within the tolerance of the hour, a shorter one does not', async () => {
  const planner = new AllWordsPlanner(input(new Date(2026, 11, 10, 8, 0)), undefined, noPause);
  const r = (await planner.recommend())!;
  const hour = (await planner.period(60)).period.late!;
  // Within 15% of the hour plus the comparison's error (5% of the hour at 32 runs; 16 runs
  // at the least: √2 more).
  expect(r.answer.period.late!).toBeLessThanOrEqual(hour * (1 + NEAR_SHARE + 0.05 * Math.SQRT2));
  const shorter = ALL_WORD_MINUTES.filter((m) => m < r.minutes).at(-1);
  if (shorter !== undefined) {
    const late = (await planner.period(shorter)).period.late;
    expect(late === null || late > hour * (1 + NEAR_SHARE)).toBe(true);
  }
  // Asking again reuses everything.
  const work = { ...planner.work };
  await planner.recommend();
  expect(planner.work).toEqual(work);
}, 120_000);

test('cancelling stops the planning', async () => {
  const controller = new AbortController();
  const planner = new AllWordsPlanner(
    input(new Date(2026, 11, 10, 8, 0)),
    controller.signal,
    async () => {
      controller.abort();
    },
  );
  await expect(planner.recommend()).rejects.toThrow();
}, 60_000);
