// A missed deadline (P4b, approved 2026-12-10), on a real database with the real migrations:
// an all-word goal whose deadline passes before it is complete keeps prioritizing its words
// (new ones from its words only, at its own pace within its daily time) until it is complete
// or the learner ends it; the deadline stays as chosen, and whether it was met is told from it.
// Goals saved before keep their behaviour (ended at the deadline) until edited.
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { getTodayPlan } from '@/features/study/dailyPlanService';
import { NEW_WORDS_PER_DAY } from '@/features/study/dailyPlan';

import { addDays, fromDayKey, toDayKey } from './goalPlan';
import {
  deadlineResult,
  endGoal,
  getGoal,
  getGoalProgress,
  goalShapesToday,
  newCardsPerDay,
  saveGoal,
} from './goalService';

let db: Db;
let goalFolder: string;
let otherFolder: string;
const START = new Date(2026, 6, 1, 9, 0);
const DEADLINE = addDays(toDayKey(START), 5);
/** A morning after the deadline. */
const AFTER = new Date(fromDayKey(addDays(DEADLINE, 3))!.getTime() + 9 * 3600_000);

beforeEach(async () => {
  ({ db } = await createTestDrizzle());
  goalFolder = createFolder(db, '駅', START).id;
  otherFolder = createFolder(db, '食べ物', START).id;
  for (let i = 0; i < 40; i++) createCard(db, { term: `駅${i}`, folderId: goalFolder }, START);
  // Older words elsewhere: without a goal, the library's oldest new words come first.
  for (let i = 0; i < 40; i++) {
    createCard(
      db,
      { term: `食${i}`, folderId: otherFolder },
      new Date(START.getTime() - 86_400_000),
    );
  }
});

const saveDeadlineGoal = (allWords: boolean, minutesPerDay: number | null = 15) =>
  saveGoal(
    db,
    'ja',
    {
      scopes: [{ kind: 'folder', folderId: goalFolder }],
      deadline: DEADLINE,
      minutesPerDay,
      newWords: { kind: 'by', lastNewDay: DEADLINE },
      coverageTarget: 1,
      allWords,
    },
    START,
  );

/** Today's list (no answers yet in these tests: every word in it is new). */
const todayIds = () => getTodayPlan(db, 'ja', AFTER).queue;

test('past its deadline, an all-word goal keeps going: still active, its words first', () => {
  saveDeadlineGoal(true);
  const today = getTodayPlan(db, 'ja', AFTER);
  const progress = getGoalProgress(db, 'ja', AFTER)!;
  expect(progress.plan.status).toBe('past-deadline');
  expect(goalShapesToday(progress)).toBe(true);
  expect(getGoal(db, 'ja')?.status).toBe('active');
  // New words keep coming, all from the goal's words.
  expect(today.newLeft).toBeGreaterThan(0);
  const goalWords = new Set(
    db.query.cards
      .findMany({ where: (c, { eq }) => eq(c.folderId, goalFolder) })
      .sync()
      .map((c) => c.id),
  );
  const ids = todayIds();
  expect(ids.length).toBe(today.newLeft);
  expect(ids.length).toBeGreaterThan(0);
  expect(ids.every((id) => goalWords.has(id))).toBe(true);
});

test('the deadline stays as chosen, and is told as missed', () => {
  saveDeadlineGoal(true);
  getTodayPlan(db, 'ja', AFTER);
  const goal = getGoal(db, 'ja')!;
  expect(goal.deadline).toBe(DEADLINE);
  expect(deadlineResult(goal, null, toDayKey(AFTER))).toBe('missed');
  expect(deadlineResult(goal, null, toDayKey(START))).toBe('ahead');
  expect(deadlineResult(goal, DEADLINE, toDayKey(AFTER))).toBe('met');
  expect(deadlineResult(goal, addDays(DEADLINE, 1), toDayKey(AFTER))).toBe('missed');
});

test('without a daily time, the usual number of new words a day, from its words', () => {
  saveDeadlineGoal(true, null);
  expect(newCardsPerDay(db, 'ja', AFTER)).toBe(NEW_WORDS_PER_DAY);
  expect(getGoalProgress(db, 'ja', AFTER)!.plan.status).toBe('past-deadline');
});

test('it ends only when the learner ends it (kept as history, "ended" after its deadline)', () => {
  saveDeadlineGoal(true);
  endGoal(db, 'ja', AFTER);
  expect(getGoal(db, 'ja')).toBeNull();
});

test('a goal saved before keeps its behaviour: ended at its deadline, no new words from it', () => {
  saveDeadlineGoal(false);
  const progress = getGoalProgress(db, 'ja', AFTER)!;
  expect(progress.plan.status).toBe('ended');
  expect(goalShapesToday(progress)).toBe(false);
});
