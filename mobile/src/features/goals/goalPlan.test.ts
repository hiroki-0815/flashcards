// Task 7B.1 plan rules: a goal's new cards are spread over the days left, the last fifth of
// the days kept for reviews; worked out again every day, so falling behind spreads the rest.
import {
  addDays,
  daysBetween,
  fromDayKey,
  introDays,
  newCardDaysLeft,
  planGoal,
  toDayKey,
} from './goalPlan';

const counts = (total: number, notStarted: number, startedToday = 0, established = 0) => ({
  total,
  notStarted,
  startedToday,
  established,
});

describe('days', () => {
  test('a day key is the local calendar date', () => {
    expect(toDayKey(new Date(2026, 11, 4, 23, 59))).toBe('2026-12-04');
    expect(toDayKey(new Date(2026, 0, 9, 0, 0))).toBe('2026-01-09');
  });

  test('counting days works across month and year ends', () => {
    expect(daysBetween('2026-12-25', '2027-01-08')).toBe(14);
    expect(daysBetween('2026-02-28', '2026-03-01')).toBe(1);
    expect(daysBetween('2026-12-10', '2026-12-04')).toBe(-6);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  test('impossible dates are rejected', () => {
    expect(fromDayKey('2026-02-30')).toBeNull();
    expect(fromDayKey('2026-13-01')).toBeNull();
    expect(fromDayKey('tomorrow')).toBeNull();
    expect(fromDayKey('')).toBeNull();
  });
});

test('the last fifth of the days (rounded down) is for reviews only', () => {
  expect([1, 4, 5, 7, 14, 30].map(introDays)).toEqual([1, 4, 4, 6, 12, 24]);
});

describe('planGoal', () => {
  const day0 = '2026-12-04';
  const deadline = addDays(day0, 13); // 14 days including the first

  test('50 cards in 14 days: 5 new cards a day (12 days for new cards, 2 for reviews)', () => {
    expect(planGoal(counts(50, 50), day0, deadline, day0)).toEqual({
      daysLeft: 14,
      dailyNew: 5,
      doneToday: 0,
      status: 'on-track',
    });
  });

  test("today's target stays the same while studying today", () => {
    const plan = planGoal(counts(50, 47, 3), day0, deadline, day0);
    expect(plan).toMatchObject({ dailyNew: 5, doneToday: 3 });
  });

  test('falling behind: the rest is spread over the remaining days and it says so', () => {
    const today = addDays(day0, 3); // 3 days passed with nothing studied; 11 days left
    expect(planGoal(counts(50, 50), day0, deadline, today)).toEqual({
      daysLeft: 11,
      dailyNew: 6, // 50 over 9 days for new cards
      doneToday: 0,
      status: 'behind',
    });
  });

  test('keeping up with the plan is on track', () => {
    const today = addDays(day0, 3); // the plan expected 50 × 3/12 = 13 (rounded up)
    expect(planGoal(counts(50, 37), day0, deadline, today).status).toBe('on-track');
    expect(planGoal(counts(50, 38), day0, deadline, today).status).toBe('behind');
  });

  test('on the deadline day everything left is due that day', () => {
    expect(planGoal(counts(50, 8), day0, deadline, deadline)).toMatchObject({
      daysLeft: 1,
      dailyNew: 8,
    });
  });

  test('after the deadline the goal has ended and asks for nothing', () => {
    expect(planGoal(counts(50, 8), day0, deadline, addDays(deadline, 1))).toEqual({
      daysLeft: 0,
      dailyNew: 0,
      doneToday: 0,
      status: 'ended',
    });
  });

  test('every card studied at least once: no new cards left, reviews continue', () => {
    expect(planGoal(counts(50, 0), day0, deadline, addDays(day0, 5))).toMatchObject({
      dailyNew: 0,
      status: 'all-started',
    });
  });

  test("the last new cards started today still show as today's target, done", () => {
    expect(planGoal(counts(50, 0, 4), day0, deadline, addDays(day0, 11))).toMatchObject({
      dailyNew: 4, // 4 left this morning; today is the last day for new cards
      doneToday: 4,
      status: 'all-started',
    });
  });

  test('the review-only days stay fixed: on the last 2 of 14 days no new cards are planned', () => {
    // On track: 5 a day on days 1–12, the plan's last day for new cards.
    expect(newCardDaysLeft(day0, deadline, addDays(day0, 11))).toBe(1);
    expect(newCardDaysLeft(day0, deadline, day0)).toBe(12);
    // Behind after day 12: what's left is spread over the days that remain.
    expect(newCardDaysLeft(day0, deadline, addDays(day0, 12))).toBe(2);
    expect(planGoal(counts(50, 6), day0, deadline, addDays(day0, 12)).dailyNew).toBe(3);
  });

  test('cards added to the folder later raise the daily number', () => {
    expect(planGoal(counts(74, 74), day0, deadline, day0).dailyNew).toBe(7);
  });

  test('a one-day goal (deadline today) asks for everything today', () => {
    expect(planGoal(counts(9, 9), day0, day0, day0)).toMatchObject({ daysLeft: 1, dailyNew: 9 });
  });
});
