// Unified study U1: today's list from a real SQLite database. Requirements (approved
// 2026-12-06): with an active goal, its daily share of new words from its places (the
// planning engine's own number) plus due reviews from everywhere; without one (or paused),
// 10 new words from the whole library; studying moves words from "left" to "done"; a goal's
// minutes cap the reviews but never its planned new words; extra practice is known words only.
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard } from '@/features/cards/cardService';
import { addDays, toDayKey } from '@/features/goals/goalPlan';
import { getGoalProgress, pauseGoal, saveGoal } from '@/features/goals/goalService';
import { learnerPace } from '@/features/goals/workloadService';
import { createFolder } from '@/features/library/folderService';

import { getExtraPractice, getTodayPlan } from './dailyPlanService';
import { gradeCard } from './reviewService';

let db: Db;
const NOW = new Date(2026, 11, 6, 8, 0); // Sun 6 Dec 2026
const DAY = 86_400_000;
const PAST = new Date(NOW.getTime() - 10 * DAY);
let station: string;
let food: string;
const ids: Record<string, string[]> = {};

function add(key: string, n: number, folderId: string | null, studied = false) {
  ids[key] = [];
  for (let i = 0; i < n; i++) {
    const card = createCard(
      db,
      { term: `${key}${i}`, folderId },
      new Date(PAST.getTime() - (100 - i) * 60_000),
    );
    // Studied 10 days ago ("Again"): due again long since.
    if (studied) gradeCard(db, card.id, 'again', PAST);
    ids[key].push(card.id);
  }
}

beforeEach(async () => {
  ({ db } = await createTestDrizzle());
  station = createFolder(db, '駅', PAST).id;
  food = createFolder(db, '食べ物', PAST).id;
  add('stationNew', 12, station);
  add('foodNew', 15, food);
  add('foodDue', 6, food, true);
  add('inboxDue', 3, null, true);
});

const plan = (at = NOW) => getTodayPlan(db, 'ja', at);

test('without a goal: due reviews from everywhere and 10 new words from the whole library', () => {
  const p = plan();
  expect(p.goal).toBe(false);
  expect(p.reviewsLeft).toBe(9);
  expect(p.newLeft).toBe(10);
  expect(p.left).toBe(19);
  expect(p.done).toBe(0);
  expect(p.queue).toHaveLength(19);
});

test('the estimate: reviews once each, new words their learning answers, at the learner pace', () => {
  const p = plan();
  const pace = learnerPace(db, 'ja', NOW);
  expect(p.minutes).toBe(
    Math.ceil(((9 + 10 * pace.answersPerNewCard) * pace.secondsPerAnswer) / 60),
  );
});

test('with a goal: its daily share of new words, only from its places; reviews from everywhere', () => {
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station }], deadline: addDays(toDayKey(NOW), 9) },
    NOW,
  );
  const share = getGoalProgress(db, 'ja', NOW)!.plan.dailyNew;
  const p = plan();
  expect(p.goal).toBe(true);
  expect(p.newLeft).toBe(share);
  expect(p.queue.filter((id) => ids.stationNew.includes(id))).toHaveLength(share);
  expect(p.queue.some((id) => ids.foodNew.includes(id))).toBe(false);
  expect(p.reviewsLeft).toBe(9); // food and Inbox reviews are not left behind
});

test("a paused goal doesn't shape the day: back to 10 new words from everywhere", () => {
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station }], deadline: addDays(toDayKey(NOW), 9) },
    NOW,
  );
  pauseGoal(db, 'ja', NOW);
  const p = plan();
  expect(p.goal).toBe(false);
  expect(p.newLeft).toBe(10);
});

test('after the deadline (goal not ended yet): back to 10 new words from everywhere', () => {
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station }], deadline: addDays(toDayKey(NOW), 2) },
    NOW,
  );
  const p = plan(new Date(NOW.getTime() + 5 * DAY));
  expect(p.goal).toBe(false);
  expect(p.newLeft).toBe(10);
});

test('studying moves words from left to done, and the list keeps agreeing with the count', () => {
  const before = plan();
  const later = new Date(NOW.getTime() + 60_000);
  const [first, second, third] = before.queue;
  gradeCard(db, first, 'good', later);
  gradeCard(db, second, 'again', later); // comes back in the session, but is done for the day
  gradeCard(db, third, 'again', later);
  const after = plan(new Date(NOW.getTime() + 120_000));
  expect(after.done).toBe(3);
  expect(after.left).toBe(before.left - 3);
  // The same words remain (new words are spread again over the reviews left).
  expect([...after.queue].sort()).toEqual(before.queue.slice(3).sort());
  expect(after.done + after.left).toBe(before.left);
});

test("a goal's minutes cap the reviews (most overdue kept), never its planned new words", () => {
  saveGoal(
    db,
    'ja',
    {
      scopes: [{ kind: 'folder', folderId: station }],
      deadline: addDays(toDayKey(NOW), 9),
      minutesPerDay: 1,
    },
    NOW,
  );
  const share = getGoalProgress(db, 'ja', NOW)!.plan.dailyNew;
  const pace = learnerPace(db, 'ja', NOW);
  const p = plan();
  expect(p.newLeft).toBe(share);
  const budget = Math.max(
    0,
    Math.floor(60 / pace.secondsPerAnswer - share * pace.answersPerNewCard),
  );
  expect(p.reviewsLeft).toBe(Math.min(9, budget));
  expect(p.reviewsLeft).toBeLessThan(9);
});

test("answers already given today use up the goal's minutes", () => {
  const goal = {
    scopes: [{ kind: 'folder' as const, folderId: station }],
    deadline: addDays(toDayKey(NOW), 9),
    minutesPerDay: 1,
  };
  saveGoal(db, 'ja', goal, NOW);
  const before = plan();
  const later = new Date(NOW.getTime() + 60_000);
  const reviewsFirst = before.queue.filter((id) => [...ids.foodDue, ...ids.inboxDue].includes(id));
  gradeCard(db, reviewsFirst[0], 'good', later);
  gradeCard(db, reviewsFirst[1], 'good', later);
  const pace = learnerPace(db, 'ja', later);
  const after = plan(later);
  // 1 minute of answers, less the 2 given and the planned new words.
  const budget = Math.floor(
    60 / pace.secondsPerAnswer - 2 - after.newLeft * pace.answersPerNewCard,
  );
  expect(after.reviewsLeft).toBe(Math.max(0, Math.min(7, budget)));
  expect(after.reviewsLeft).toBeLessThan(before.reviewsLeft - 1);
});

test('a new learner (no history): about 8 s an answer, 3 answers a new word', async () => {
  const { db: fresh } = await createTestDrizzle();
  for (let i = 0; i < 15; i++) createCard(fresh, { term: `w${i}` }, PAST);
  // 10 new words × 3 answers × 8 s = 240 s.
  expect(getTodayPlan(fresh, 'ja', NOW).minutes).toBe(4);
});

test("a goal's new words started today count against its share", () => {
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station }], deadline: addDays(toDayKey(NOW), 9) },
    NOW,
  );
  const share = getGoalProgress(db, 'ja', NOW)!.plan.dailyNew;
  const firstNew = plan().queue.find((id) => ids.stationNew.includes(id))!;
  gradeCard(db, firstNew, 'good', NOW);
  expect(plan().newLeft).toBe(share - 1);
});

test('the day after: yesterday\'s words are not "done" any more', () => {
  gradeCard(db, plan().queue[0], 'good', NOW);
  expect(plan().done).toBe(1);
  expect(plan(new Date(NOW.getTime() + DAY)).done).toBe(0);
});

test('extra practice: known words not studied today; never new words', () => {
  const studied = plan().queue.find((id) => ids.foodDue.includes(id))!;
  gradeCard(db, studied, 'good', NOW);
  const extra = getExtraPractice(db, 'ja', NOW);
  expect(extra).toHaveLength(8);
  expect(extra).not.toContain(studied);
  expect(extra.some((id) => [...ids.stationNew, ...ids.foodNew].includes(id))).toBe(false);
});

test('an empty library: nothing to do', () => {
  return createTestDrizzle().then(({ db: empty }) => {
    expect(getTodayPlan(empty, 'ja', NOW)).toMatchObject({
      queue: [],
      left: 0,
      done: 0,
      minutes: 0,
    });
  });
});
