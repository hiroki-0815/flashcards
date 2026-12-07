// Goal completion (C10) against a real SQLite database with the real migrations and FSRS.
// Requirements (approved 2026-12-06):
// - a goal is completed when every one of its words has memory established (long-term stage,
//   stability ≥ 21 days, recall now ≥ 85%): automatically, once, with its time; never
//   reopened when a word is forgotten later; reviews and history go on unchanged;
// - 90%, 95% and 100% are celebrated once each; a jump shows only the highest;
// - updates are atomic and idempotent; a paused goal does not complete; an empty goal (every
//   word deleted) never completes; a completed goal does not block a new one;
// - the same criteria apply to ordinary and adaptive goals; an ordinary goal past its deadline
//   is not abandoned: it can continue as an adaptive goal, keeping its date and history.
import type { DatabaseSync } from 'node:sqlite';

import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, deleteCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { setMemoryTarget } from '@/features/settings/settingsService';
import { getTodayPlan } from '@/features/study/dailyPlanService';
import { getProgress, gradeCard } from '@/features/study/reviewService';

import {
  checkGoalCompletion,
  continueGoal,
  getCelebration,
  markCelebrated,
  milestoneOf,
} from './completionService';
import { addDays, toDayKey } from './goalPlan';
import { raisePlanMilestone } from './goalRepository';
import { countsForGoal, getGoal, pauseGoal, resumeGoal, saveGoal } from './goalService';

let db: Db;
let sqlite: DatabaseSync;
let station: string;
const DAY = 24 * 60 * 60 * 1000;
/** Words get their first answer here; their memory is established some weeks later. */
const START = new Date(2026, 6, 1, 9, 0);

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
  station = createFolder(db, '駅', START).id;
});

const addWords = (n: number, prefix = '駅') =>
  Array.from({ length: n }, (_, i) =>
    createCard(db, { term: `${prefix}${i}`, folderId: station }, START),
  ).map((c) => c.id);

/**
 * Answers "good" each time the words are due until their memory is established (all at the
 * same times); returns the moment it happened.
 */
function establish(ids: string[], from = START): Date {
  let now = from;
  for (let i = 0; i < 20; i++) {
    for (const id of ids) gradeCard(db, id, 'good', now);
    const p = getProgress(db, ids[0], now);
    if (p.state === 2 && p.stability >= 21) return now;
    now = new Date(Math.max(p.due.getTime(), now.getTime() + 60_000));
  }
  throw new Error('memory never established');
}

const saveOrdinary = (now: Date, days = 60) =>
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station }], deadline: addDays(toDayKey(now), days) },
    now,
  );
const planRow = () =>
  sqlite.prepare('SELECT * FROM study_plans ORDER BY created_at DESC LIMIT 1').get() as Record<
    string,
    unknown
  >;
const logCount = () =>
  (sqlite.prepare('SELECT COUNT(*) AS n FROM review_logs').get() as { n: number }).n;

describe('milestones of a share', () => {
  test('90, 95 and 100 %, and nothing for an empty goal', () => {
    expect(milestoneOf(0, 0)).toBe(0);
    expect(milestoneOf(0, 10)).toBe(0);
    expect(milestoneOf(89, 100)).toBe(0);
    expect(milestoneOf(90, 100)).toBe(90);
    expect(milestoneOf(94, 100)).toBe(90);
    expect(milestoneOf(95, 100)).toBe(95);
    expect(milestoneOf(999, 1000)).toBe(95);
    expect(milestoneOf(9, 10)).toBe(90);
    expect(milestoneOf(19, 20)).toBe(95);
    expect(milestoneOf(1, 1)).toBe(100);
    expect(milestoneOf(100, 100)).toBe(100);
  });
});

describe('completing a goal', () => {
  test('every word established: completed automatically, with its time; it is no longer current', () => {
    const ids = addWords(5);
    const at = establish(ids);
    saveOrdinary(at);
    expect(checkGoalCompletion(db, 'ja', at)).toBe(100);
    expect(planRow()).toMatchObject({ status: 'completed', memory_milestone: 100 });
    expect(planRow().ended_at).toBe(at.getTime());
    expect(getGoal(db, 'ja')).toBeNull();
  });

  test("reading today's list completes it (no separate step)", () => {
    const at = establish(addWords(5));
    saveOrdinary(at);
    getTodayPlan(db, 'ja', at);
    expect(planRow().status).toBe('completed');
  });

  test('one word short of the criteria: not completed', () => {
    const ids = addWords(5);
    const at = establish(ids.slice(0, 4));
    gradeCard(db, ids[4], 'good', at); // studied, not established
    saveOrdinary(at);
    expect(checkGoalCompletion(db, 'ja', at)).toBeNull(); // 4 of 5 = 80%: no milestone
    expect(planRow()).toMatchObject({ status: 'active', memory_milestone: 0 });
  });

  test('long-term review alone is not enough: stability must reach 21 days', () => {
    const ids = addWords(3);
    let now = START;
    for (let i = 0; i < 10 && getProgress(db, ids[0], now).state !== 2; i++) {
      for (const id of ids) gradeCard(db, id, 'good', now);
      now = new Date(Math.max(getProgress(db, ids[0], now).due.getTime(), now.getTime() + 60_000));
    }
    expect(getProgress(db, ids[0], now).state).toBe(2);
    expect(getProgress(db, ids[0], now).stability).toBeLessThan(21);
    saveOrdinary(now);
    expect(checkGoalCompletion(db, 'ja', now)).toBeNull();
    expect(planRow().status).toBe('active');
  });

  test('a heavily overdue word does not qualify until it is reviewed again', () => {
    const ids = addWords(3);
    const at = establish(ids);
    const late = new Date(at.getTime() + 200 * DAY); // recall far below 85%
    saveOrdinary(late);
    expect(checkGoalCompletion(db, 'ja', late)).toBeNull();
    expect(planRow().status).toBe('active');
    for (const id of ids) gradeCard(db, id, 'good', late);
    expect(checkGoalCompletion(db, 'ja', late)).toBe(100);
  });

  test('a forgotten word ("again") does not qualify', () => {
    const ids = addWords(3);
    const at = establish(ids);
    gradeCard(db, ids[0], 'again', at);
    saveOrdinary(at);
    expect(checkGoalCompletion(db, 'ja', at)).toBeNull();
    expect(planRow().status).toBe('active');
  });

  test('the memory target setting changes nothing (actual stability, not the review interval)', () => {
    const ids = addWords(3);
    const at = establish(ids);
    saveOrdinary(at);
    const before = countsForGoal(db, 'ja', getGoal(db, 'ja')!, at);
    setMemoryTarget(db, 'high');
    expect(countsForGoal(db, 'ja', getGoal(db, 'ja')!, at)).toEqual(before);
    expect(checkGoalCompletion(db, 'ja', at)).toBe(100);
  });

  test('an adaptive goal completes the same way', () => {
    const ids = addWords(4);
    const at = establish(ids);
    saveGoal(
      db,
      'ja',
      {
        scopes: [{ kind: 'folder', folderId: station }],
        words: ids,
        deadline: null,
        milestoneOn: addDays(toDayKey(at), 10),
        minutesPerDay: 10,
      },
      at,
    );
    expect(checkGoalCompletion(db, 'ja', at)).toBe(100);
    expect(planRow()).toMatchObject({
      status: 'completed',
      milestone_on: addDays(toDayKey(at), 10),
    });
  });
});

describe('after completion', () => {
  test('never reopened when a word is forgotten; its reviews and history go on', () => {
    const ids = addWords(3);
    const at = establish(ids);
    saveOrdinary(at);
    checkGoalCompletion(db, 'ja', at);
    const logs = logCount();
    expect(logs).toBeGreaterThan(0);
    const later = new Date(at.getTime() + 2 * DAY);
    gradeCard(db, ids[0], 'again', later);
    expect(logCount()).toBe(logs + 1);
    expect(checkGoalCompletion(db, 'ja', later)).toBeNull();
    expect(planRow()).toMatchObject({ status: 'completed', memory_milestone: 100 });
    // The forgotten word comes back like any other.
    expect(getTodayPlan(db, 'ja', new Date(later.getTime() + DAY)).reviewsLeft).toBeGreaterThan(0);
    expect(getProgress(db, ids[1], later).stability).toBeGreaterThanOrEqual(21);
  });

  test('a completed goal does not block a new one, and stays as it was', () => {
    const at = establish(addWords(3));
    saveOrdinary(at);
    checkGoalCompletion(db, 'ja', at);
    const done = planRow();
    addWords(2, '新');
    saveOrdinary(at, 30);
    expect(getGoal(db, 'ja')).toMatchObject({ status: 'active' });
    const rows = sqlite.prepare('SELECT id, status FROM study_plans ORDER BY created_at').all();
    expect(rows).toEqual([
      { id: done.id, status: 'completed' },
      { id: expect.any(String), status: 'active' },
    ]);
  });

  test('checking again (repeated reads, a restart) changes nothing', () => {
    const at = establish(addWords(3));
    saveOrdinary(at);
    checkGoalCompletion(db, 'ja', at);
    const row = planRow();
    for (let i = 0; i < 3; i++) {
      expect(checkGoalCompletion(db, 'ja', new Date(at.getTime() + i * DAY))).toBeNull();
      getTodayPlan(db, 'ja', new Date(at.getTime() + i * DAY));
    }
    expect(planRow()).toEqual(row);
  });
});

describe('when it does not complete', () => {
  test('paused: it waits; resumed, it completes', () => {
    const at = establish(addWords(3));
    saveOrdinary(at);
    pauseGoal(db, 'ja', at);
    expect(checkGoalCompletion(db, 'ja', at)).toBeNull();
    getTodayPlan(db, 'ja', at);
    expect(planRow()).toMatchObject({ status: 'paused', memory_milestone: 0 });
    resumeGoal(db, 'ja', at);
    expect(checkGoalCompletion(db, 'ja', at)).toBe(100);
  });

  test('every word deleted: an empty goal never completes or reaches a milestone', () => {
    const ids = addWords(3);
    const at = establish(ids);
    saveOrdinary(at);
    for (const id of ids) deleteCard(db, id, at);
    expect(checkGoalCompletion(db, 'ja', at)).toBeNull();
    expect(planRow()).toMatchObject({ status: 'active', memory_milestone: 0 });
  });

  test('an ordinary goal past its deadline is not ended or completed by the date', () => {
    const ids = addWords(3);
    gradeCard(db, ids[0], 'good', START);
    saveOrdinary(START, 5);
    const afterDeadline = new Date(START.getTime() + 20 * DAY);
    getTodayPlan(db, 'ja', afterDeadline);
    expect(planRow()).toMatchObject({ status: 'active', memory_milestone: 0, ended_at: null });
  });
});

describe('celebrations', () => {
  /** 20 words: established one group at a time. */
  function twentyWords() {
    const ids = addWords(20);
    const at = establish(ids.slice(0, 18));
    for (const id of ids.slice(18)) gradeCard(db, id, 'good', at);
    saveOrdinary(at);
    return { ids, at };
  }

  test('90%, then 95%, then 100%: each celebrated once, in order', () => {
    const { ids, at } = twentyWords();
    expect(checkGoalCompletion(db, 'ja', at)).toBe(90);
    const c90 = getCelebration(db, 'ja')!;
    expect(c90.milestone).toBe(90);
    markCelebrated(db, c90);
    expect(getCelebration(db, 'ja')).toBeNull();
    expect(checkGoalCompletion(db, 'ja', at)).toBeNull(); // 90 again: nothing new

    const at19 = establish([ids[18]], at);
    for (const id of ids.slice(0, 18)) gradeCard(db, id, 'good', at19); // keep them fresh
    expect(checkGoalCompletion(db, 'ja', at19)).toBe(95);
    expect(getCelebration(db, 'ja')!.milestone).toBe(95);
    markCelebrated(db, getCelebration(db, 'ja')!);

    const at20 = establish([ids[19]], at19);
    for (const id of ids.slice(0, 19)) gradeCard(db, id, 'good', at20);
    expect(checkGoalCompletion(db, 'ja', at20)).toBe(100);
    expect(getCelebration(db, 'ja')!.milestone).toBe(100);
    markCelebrated(db, getCelebration(db, 'ja')!);
    expect(getCelebration(db, 'ja')).toBeNull();
    expect(planRow()).toMatchObject({ celebrated_milestone: 100, memory_milestone: 100 });
  });

  test('a jump from nothing to 100% shows only the completion, once', () => {
    const at = establish(addWords(20));
    saveOrdinary(at);
    expect(checkGoalCompletion(db, 'ja', at)).toBe(100);
    const celebration = getCelebration(db, 'ja')!;
    expect(celebration.milestone).toBe(100);
    markCelebrated(db, celebration);
    markCelebrated(db, celebration); // twice (e.g. two screens): no harm
    expect(getCelebration(db, 'ja')).toBeNull();
    expect(planRow().celebrated_milestone).toBe(100);
  });

  test('not celebrated yet: still there after a restart (stored), until shown', () => {
    const { at } = twentyWords();
    checkGoalCompletion(db, 'ja', at);
    expect(getCelebration(db, 'ja')).toEqual(getCelebration(db, 'ja'));
    expect(getCelebration(db, 'ja')!.milestone).toBe(90);
  });

  test('dropping below a milestone and reaching it again does not celebrate it again', () => {
    const { ids, at } = twentyWords();
    checkGoalCompletion(db, 'ja', at);
    markCelebrated(db, getCelebration(db, 'ja')!);
    gradeCard(db, ids[0], 'again', at); // 17 of 20: below 90%
    expect(checkGoalCompletion(db, 'ja', at)).toBeNull();
    const again = establish([ids[0]], at);
    for (const id of ids.slice(1, 18)) gradeCard(db, id, 'good', again);
    expect(checkGoalCompletion(db, 'ja', again)).toBeNull();
    expect(getCelebration(db, 'ja')).toBeNull();
  });

  test('a lower milestone is never celebrated after a higher one', () => {
    const at = establish(addWords(20));
    saveOrdinary(at);
    checkGoalCompletion(db, 'ja', at);
    markCelebrated(db, getCelebration(db, 'ja')!);
    markCelebrated(db, { planId: planRow().id as string, milestone: 90, words: 20 });
    expect(planRow().celebrated_milestone).toBe(100);
  });
});

describe('continuing after the deadline', () => {
  test('becomes adaptive: the original date, the words, the progress and the history stay', () => {
    const ids = addWords(6);
    gradeCard(db, ids[0], 'good', START);
    saveOrdinary(START, 5);
    const original = getGoal(db, 'ja')!.deadline!;
    const plan = planRow();
    const logs = logCount();
    const progress = getProgress(db, ids[0], START);
    const after = new Date(START.getTime() + 20 * DAY);
    continueGoal(db, 'ja', 10, after);
    const goal = getGoal(db, 'ja')!;
    expect(goal).toMatchObject({
      id: plan.id,
      status: 'active',
      deadline: null,
      milestoneOn: original,
      minutesPerDay: 10,
      finalCheck: false,
    });
    expect([...goal.words!].sort()).toEqual([...ids].sort());
    expect(logCount()).toBe(logs);
    expect(getProgress(db, ids[0], START)).toEqual(progress);
    // Its day is worked out as for any adaptive goal: new words today.
    expect(getTodayPlan(db, 'ja', after).newLeft).toBeGreaterThan(0);
  });

  test('only an ordinary goal past its deadline can continue', () => {
    addWords(3);
    expect(() => continueGoal(db, 'ja', 10, START)).toThrow(); // no goal
    saveOrdinary(START, 5);
    expect(() => continueGoal(db, 'ja', 10, START)).toThrow(); // before the deadline
    continueGoal(db, 'ja', 10, new Date(START.getTime() + 20 * DAY));
    expect(() => continueGoal(db, 'ja', 10, new Date(START.getTime() + 21 * DAY))).toThrow(); // adaptive now
  });
});

describe('the stored update on its own (atomic and idempotent, whoever calls it)', () => {
  test('never lowers a milestone, and repeating it changes nothing (not even the time)', () => {
    addWords(3);
    saveOrdinary(START);
    const id = planRow().id as string;
    raisePlanMilestone(db, id, 95, START);
    const row = planRow();
    raisePlanMilestone(db, id, 95, new Date(START.getTime() + DAY));
    raisePlanMilestone(db, id, 90, new Date(START.getTime() + DAY));
    expect(planRow()).toEqual(row);
    expect(row).toMatchObject({ memory_milestone: 95, status: 'active' });
  });

  test('a paused or finished plan is left alone', () => {
    addWords(3);
    saveOrdinary(START);
    const id = planRow().id as string;
    pauseGoal(db, 'ja', START);
    raisePlanMilestone(db, id, 100, START);
    expect(planRow()).toMatchObject({ status: 'paused', memory_milestone: 0, ended_at: null });
  });
});

test('an "At my own pace" goal completes the same way: every word established', () => {
  const ids = addWords(5);
  const at = establish(ids);
  saveGoal(
    db,
    'ja',
    {
      scopes: [{ kind: 'folder', folderId: station }],
      words: ids,
      deadline: null,
      adaptive: true,
      milestoneOn: null,
      minutesPerDay: 10,
    },
    at,
  );
  expect(checkGoalCompletion(db, 'ja', at)).toBe(100);
  expect(planRow()).toMatchObject({ status: 'completed', adaptive: 1, milestone_on: null });
});

test('continuing an ordinary goal past its deadline: adaptive, the old deadline its chosen day', () => {
  const ids = addWords(3);
  saveOrdinary(START, 5);
  const later = new Date(START.getTime() + 10 * DAY);
  continueGoal(db, 'ja', 10, later);
  expect(getGoal(db, 'ja')).toMatchObject({
    adaptive: true,
    milestoneOn: addDays(toDayKey(START), 5),
    minutesPerDay: 10,
  });
  expect(ids).toHaveLength(3);
});
