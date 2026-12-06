// Phase 7B P5: the deadline top-up rule. Requirements (plan P5): only in the goal's last 3
// days; only studied cards that won't come back before the deadline and whose predicted recall
// at the end of the deadline day is below the memory target; weakest first; spread over the
// days left; never over the daily time (budget).
import { predictRecall, type Progress } from '@/features/study/scheduler';

import { addDays, toDayKey } from './goalPlan';
import { pickTopUps, TOP_UP_DAYS, type TopUpInput } from './topUp';

const NOW = new Date(2026, 12 - 1, 16, 8, 0); // Dec 16, 08:00 local
const today = toDayKey(NOW);
const DAY = 86_400_000;

/** A learned card last answered `daysAgo` days ago, stability `stability` days, due on day `dueIn`. */
const card = (id: string, stability: number, daysAgo: number, dueIn: number) => ({
  id,
  progress: {
    due: new Date(NOW.getTime() + dueIn * DAY),
    stability,
    difficulty: 5,
    scheduledDays: Math.round(stability),
    learningSteps: 0,
    reps: 4,
    lapses: 0,
    state: 2,
    lastReview: new Date(NOW.getTime() - daysAgo * DAY),
  } satisfies Progress,
});

const input = (over: Partial<TopUpInput> = {}): TopUpInput => ({
  now: NOW,
  deadline: addDays(today, 2), // today is the first of the last 3 days
  retention: 0.9,
  cards: [],
  doneToday: 0,
  budget: null,
  ...over,
});

test('the top-up covers the last 3 days only', () => {
  const weak = [card('weak', 3, 20, 10)];
  expect(TOP_UP_DAYS).toBe(3);
  expect(pickTopUps(input({ cards: weak, deadline: addDays(today, 3) }))).toEqual([]);
  expect(pickTopUps(input({ cards: weak, deadline: addDays(today, 2) }))).toEqual(['weak']);
  expect(pickTopUps(input({ cards: weak, deadline: today }))).toEqual(['weak']);
  expect(pickTopUps(input({ cards: weak, deadline: addDays(today, -1) }))).toEqual([]);
});

test('only cards likely forgotten by the end of the deadline day', () => {
  const end = new Date(2026, 11, 19); // start of the day after the deadline (Dec 18)
  const strong = card('strong', 200, 5, 100);
  const weak = card('weak', 3, 20, 10);
  expect(predictRecall(strong.progress, end)).toBeGreaterThan(0.9);
  expect(predictRecall(weak.progress, end)).toBeLessThan(0.9);
  expect(pickTopUps(input({ cards: [strong, weak] }))).toEqual(['weak']);
});

test('cards that come back by the deadline anyway, and never-studied cards, are left alone', () => {
  const dueTomorrow = card('due-tomorrow', 3, 20, 1);
  const dueOnDeadlineEvening = { ...card('deadline-evening', 3, 20, 0), id: 'deadline-evening' };
  dueOnDeadlineEvening.progress.due = new Date(2026, 11, 18, 22, 0);
  const fresh = {
    id: 'new',
    progress: { ...card('new', 0, 0, 0).progress, state: 0, stability: 0, lastReview: null },
  };
  expect(pickTopUps(input({ cards: [dueTomorrow, dueOnDeadlineEvening, fresh] }))).toEqual([]);
});

test('a higher memory target finds more weak cards', () => {
  // Recall at the end of the deadline day is between 90 % and 95 %.
  const borderline = card('b', 40, 20, 30);
  const end = new Date(2026, 11, 19);
  const recall = predictRecall(borderline.progress, end);
  expect(recall).toBeGreaterThan(0.9);
  expect(recall).toBeLessThan(0.95);
  expect(pickTopUps(input({ cards: [borderline], retention: 0.9 }))).toEqual([]);
  expect(pickTopUps(input({ cards: [borderline], retention: 0.95 }))).toEqual(['b']);
});

test("weakest first, spread over the days left (today's share fixed for the day)", () => {
  const cards = [
    card('a', 6, 20, 10),
    card('b', 2, 20, 10),
    card('c', 4, 20, 10),
    card('d', 3, 20, 10),
    card('e', 5, 20, 10),
    card('f', 1, 20, 10),
  ];
  // 6 weak over 3 days: 2 today, the weakest (lowest stability).
  expect(pickTopUps(input({ cards }))).toEqual(['f', 'b']);
  // After answering those 2 today, they are no longer weak: nothing more today.
  expect(
    pickTopUps(input({ cards: cards.filter((c) => !['f', 'b'].includes(c.id)), doneToday: 2 })),
  ).toEqual([]);
  // On the deadline day, all that is left.
  expect(pickTopUps(input({ cards, deadline: today }))).toHaveLength(6);
});

test('never more than the time left today allows', () => {
  const cards = Array.from({ length: 9 }, (_, i) => card(`c${i}`, 2 + i, 20, 10));
  expect(pickTopUps(input({ cards }))).toHaveLength(3);
  expect(pickTopUps(input({ cards, budget: 1 }))).toEqual(['c0']);
  expect(pickTopUps(input({ cards, budget: 0 }))).toEqual([]);
  expect(pickTopUps(input({ cards, budget: 50 }))).toHaveLength(3);
});

test('recall is judged at the end of the deadline day, not today', () => {
  // Remembered well enough today, but not by the end of Dec 18.
  const fading = card('fading', 20, 19, 10);
  const end = new Date(2026, 11, 19);
  expect(predictRecall(fading.progress, NOW)).toBeGreaterThan(0.9);
  expect(predictRecall(fading.progress, end)).toBeLessThan(0.9);
  expect(pickTopUps(input({ cards: [fading] }))).toEqual(['fading']);
});
