// Phase 7B P4: does a goal fit the minutes a day? Requirements (plan P4 and the product
// decision): a goal fits when its busiest day fits the minutes; otherwise it offers the
// minutes needed, the earliest deadline that fits and how many cards fit, and each offered
// alternative must itself fit (and be the best such: one day earlier / one card more doesn't).
import { review, type Progress } from '@/features/study/scheduler';

import { checkFeasibility, MAX_GOAL_DAYS } from './feasibility';
import { addDays, toDayKey } from './goalPlan';
import { DEFAULT_PACE, forecastWorkload, type WorkloadInput } from './workload';

const NOW = new Date(2026, 11, 4, 8, 0);
const today = toDayKey(NOW);

const input = (over: Partial<WorkloadInput> = {}): WorkloadInput => ({
  now: NOW,
  startedOn: today,
  deadline: addDays(today, 13),
  notStarted: 50,
  startedToday: 0,
  started: [],
  retention: 0.9,
  pace: DEFAULT_PACE,
  ...over,
});
const busiest = (i: WorkloadInput) => forecastWorkload(i).busiest?.minutes ?? 0;

/** Learned cards all due later today (not overdue from earlier days: those are a catch-up). */
function overdue(count: number): Progress[] {
  let p: Progress = {
    due: new Date(2026, 10, 1, 8),
    stability: 0,
    difficulty: 0,
    scheduledDays: 0,
    learningSteps: 0,
    reps: 0,
    lapses: 0,
    state: 0,
    lastReview: null,
  };
  for (let i = 0; i < 6 && p.state !== 2; i++) p = review(p, 'good', p.due).progress;
  return Array.from({ length: count }, () => ({ ...p, due: new Date(2026, 11, 4, 10) }));
}

test('without a minutes limit every goal fits', () => {
  expect(checkFeasibility(input({ notStarted: 2000, deadline: today }), null).fits).toBe(true);
});

test('a goal fits when its busiest day fits the minutes, also exactly', () => {
  const most = busiest(input());
  expect(checkFeasibility(input(), most)).toEqual({ fits: true, busiestMinutes: most });
  expect(checkFeasibility(input(), most - 1).fits).toBe(false);
});

describe('every alternative offered fits, and is the best one', () => {
  const scenarios: [string, Partial<WorkloadInput>, number][] = [
    ['50 cards in 14 days with 2 minutes', {}, 2],
    ['200 cards in a week with 10 minutes', { notStarted: 200, deadline: addDays(today, 6) }, 10],
    ['30 cards today with 3 minutes', { notStarted: 30, deadline: today }, 3],
    [
      '100 cards in 2 weeks with 40 reviews due today, 8 minutes',
      { notStarted: 100, started: overdue(40) },
      8,
    ],
    [
      'a slow learner: 80 cards in 10 days, 5 minutes',
      {
        notStarted: 80,
        deadline: addDays(today, 9),
        pace: { secondsPerAnswer: 15, answersPerNewCard: 4 },
      },
      5,
    ],
  ];

  test.each(scenarios)('%s', (_name, over, minutes) => {
    const goal = input(over);
    const result = checkFeasibility(goal, minutes);
    if (result.fits) throw new Error('scenario should not fit');
    const fresh = { ...goal, startedOn: today };

    expect(result.minutesNeeded).toBe(busiest(goal));
    expect(busiest(goal)).toBeLessThanOrEqual(result.minutesNeeded);

    expect(result.earliestDeadline).not.toBeNull();
    const deadline = result.earliestDeadline!;
    expect(deadline > goal.deadline).toBe(true);
    expect(busiest({ ...fresh, deadline })).toBeLessThanOrEqual(minutes);
    const dayBefore = addDays(deadline, -1);
    if (dayBefore > goal.deadline) {
      expect(busiest({ ...fresh, deadline: dayBefore })).toBeGreaterThan(minutes);
    }

    expect(result.cardsThatFit).toBeLessThan(goal.notStarted);
    expect(busiest({ ...fresh, notStarted: result.cardsThatFit })).toBeLessThanOrEqual(minutes);
    expect(busiest({ ...fresh, notStarted: result.cardsThatFit + 1 })).toBeGreaterThan(minutes);
  });
});

test('an overdue backlog does not decide whether a goal fits', () => {
  const backlog = overdue(100).map((p) => ({ ...p, due: new Date(2026, 11, 1, 9) }));
  expect(checkFeasibility(input({ started: backlog }), 3).fits).toBe(true);
});

test('when reviews due today alone fill the time, no new cards fit and no deadline helps', () => {
  const result = checkFeasibility(input({ started: overdue(100) }), 3);
  expect(result).toMatchObject({ fits: false, cardsThatFit: 0, earliestDeadline: null });
});

test('alternatives are searched up to a year ahead, no further', () => {
  // 3000 cards at 1 minute a day cannot fit within a year.
  const result = checkFeasibility(input({ notStarted: 3000 }), 1);
  expect(result).toMatchObject({ fits: false, earliestDeadline: null });
  expect(MAX_GOAL_DAYS).toBe(365);
});

test('a goal behind its plan is judged as it stands, alternatives restart from today', () => {
  // Set 10 days ago for 14 days with all 50 cards left: the rest crowds into the last days.
  const behind = input({ startedOn: addDays(today, -10), deadline: addDays(today, 3) });
  const result = checkFeasibility(behind, 3);
  if (result.fits) throw new Error('should not fit');
  const deadline = result.earliestDeadline!;
  expect(deadline > behind.deadline).toBe(true);
  expect(busiest({ ...behind, startedOn: today, deadline })).toBeLessThanOrEqual(3);
  const dayBefore = addDays(deadline, -1);
  if (dayBefore > behind.deadline) {
    expect(busiest({ ...behind, startedOn: today, deadline: dayBefore })).toBeGreaterThan(3);
  }
  expect(
    busiest({ ...behind, startedOn: today, notStarted: result.cardsThatFit }),
  ).toBeLessThanOrEqual(3);
  expect(
    busiest({ ...behind, startedOn: today, notStarted: result.cardsThatFit + 1 }),
  ).toBeGreaterThan(3);
});

test('a deadline more than a year away is checked too', () => {
  const far = input({ notStarted: 5000, deadline: addDays(today, 400) });
  const result = checkFeasibility(far, 1);
  expect(result.busiestMinutes).toBe(busiest(far));
  expect(result).toMatchObject({ fits: false, earliestDeadline: null });
});
