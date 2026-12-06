// Phase 7B P8: which reminders to schedule. Requirements (plan P8): the next 7 days × the
// chosen times; only days with something to study; never in the past, never after the
// deadline, none while paused; ids `study-reminder:*`.
import { addDays, toDayKey } from './goalPlan';
import { MAX_REMINDER_TIMES, planReminders, REMINDER_DAYS, REMINDER_ID_PREFIX } from './reminders';
import type { DayForecast, WorkloadForecast } from './workload';

const NOW = new Date(2026, 11, 4, 9, 0); // Dec 4, 09:00 local
const today = toDayKey(NOW);

/** A forecast with `work[i]` = [new cards, reviews] on day i from today. */
function forecast(work: [number, number][], overdue = 0): WorkloadForecast {
  const days: DayForecast[] = work.map(([newCards, reviews], i) => ({
    day: addDays(today, i),
    newCards,
    reviews,
    answers: newCards * 3 + reviews,
    minutes: Math.ceil(((newCards * 3 + reviews) * 8) / 60),
  }));
  return {
    days,
    totalMinutes: days.reduce((s, d) => s + d.minutes, 0),
    busiest: days[0] ?? null,
    overdue: { reviews: overdue, answers: overdue, minutes: overdue ? 1 : 0 },
  };
}
const busy = (n: number) => Array.from({ length: n }, (): [number, number] => [5, 3]);
const plan = (over: Partial<Parameters<typeof planReminders>[0]> = {}) =>
  planReminders({
    now: NOW,
    active: true,
    deadline: addDays(today, 29),
    times: ['07:30', '18:00'],
    forecast: forecast(busy(30)),
    ...over,
  });

test('each chosen time on each of the next 7 days, from now on', () => {
  const reminders = plan();
  expect(REMINDER_DAYS).toBe(7);
  // Today 07:30 has passed (it is 09:00): 18:00 today, then both times on 6 more days.
  expect(reminders).toHaveLength(1 + 6 * 2);
  expect(reminders[0]).toMatchObject({ id: `${REMINDER_ID_PREFIX}${today}T18:00`, day: today });
  expect(reminders[0].at).toEqual(new Date(2026, 11, 4, 18, 0));
  expect(reminders[1].at).toEqual(new Date(2026, 11, 5, 7, 30));
  expect(reminders.at(-1)!.day).toBe(addDays(today, 6));
  expect(reminders.every((r) => r.at > NOW)).toBe(true);
  expect(new Set(reminders.map((r) => r.id)).size).toBe(reminders.length);
});

test('days with nothing to study get no reminder', () => {
  const reminders = plan({
    forecast: forecast([
      [0, 0],
      [0, 4],
      [0, 0],
      [2, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ]),
  });
  expect([...new Set(reminders.map((r) => r.day))]).toEqual([addDays(today, 1), addDays(today, 3)]);
});

test('nothing after the deadline', () => {
  const reminders = plan({ deadline: addDays(today, 2) });
  expect(reminders.at(-1)!.day).toBe(addDays(today, 2));
});

test('none while paused or without times', () => {
  expect(plan({ active: false })).toEqual([]);
  expect(plan({ times: [] })).toEqual([]);
});

test('times are used once each, in order, at most 3', () => {
  expect(MAX_REMINDER_TIMES).toBe(3);
  const reminders = plan({
    times: ['21:00', '12:00', '12:00', '19:00', '20:00'],
    deadline: addDays(today, 1),
  });
  expect(reminders.filter((r) => r.day === addDays(today, 1)).map((r) => r.id.slice(-5))).toEqual([
    '12:00',
    '19:00',
    '20:00',
  ]);
});

test("today's reminder counts the overdue catch-up too", () => {
  const reminders = plan({ forecast: forecast([[0, 0], ...busy(6)], 12), times: ['18:00'] });
  expect(reminders[0]).toMatchObject({ day: today, newCards: 0, reviews: 12 });
  expect(reminders[1]).toMatchObject({ day: addDays(today, 1), reviews: 3 });
});

test('a reminder at midnight belongs to its own day', () => {
  const reminders = plan({ times: ['00:00'], deadline: addDays(today, 1) });
  expect(reminders).toHaveLength(1);
  expect(reminders[0].at).toEqual(new Date(2026, 11, 5, 0, 0));
});
