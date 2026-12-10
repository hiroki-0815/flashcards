// Study goals against a real SQLite database (Task 7B.1, stored as plans since P1).
// Requirements: one current goal per learning language; a folder goal covers its subfolders;
// several places count each card once; today's plan follows real progress; pause, resume and
// end; a goal never changes cards or their progress; the daily new-card limit rises only
// for an active goal that needs it.
import type { DatabaseSync } from 'node:sqlite';

import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, getCard } from '@/features/cards/cardService';
import { createFolder, deleteFolder } from '@/features/library/folderService';
import { NEW_WORDS_PER_DAY as NEW_CARDS_PER_DAY } from '@/features/study/dailyPlan';
import { getProgress, gradeCard } from '@/features/study/reviewService';
import { getDueCards } from '@/features/study/studyQueueService';
import { isAppError } from '@/lib/errors';

import { addDays, toDayKey } from './goalPlan';
import {
  endGoal,
  getGoal,
  getGoalProgress,
  newCardsPerDay,
  pauseGoal,
  previewDailyNew,
  resumeGoal,
  saveGoal,
} from './goalService';

let db: Db;
let sqlite: DatabaseSync;
const T0 = new Date(2026, 11, 4, 9, 0); // Fri 4 Dec 2026, 09:00 local
const today = toDayKey(T0);
const inDays = (n: number) => addDays(today, n);
const atDay = (n: number, hour = 9) => new Date(2026, 11, 4 + n, hour, 0);

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
});

function addCards(n: number, folderId: string | null = null, language: 'ja' | 'en' = 'ja') {
  return Array.from({ length: n }, (_, i) =>
    createCard(
      db,
      { term: `語${i}`, folderId, language },
      new Date(T0.getTime() - 60_000 * (n - i)),
    ),
  );
}

function errorCode(fn: () => unknown) {
  try {
    fn();
  } catch (e) {
    if (isAppError(e)) return e.code;
    throw e;
  }
  return 'no error';
}

test('a saved goal is read back, starting today', () => {
  const station = createFolder(db, '駅', T0);
  addCards(3, station.id);
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station.id }], deadline: inDays(13) },
    T0,
  );
  expect(getGoal(db, 'ja')).toEqual({
    id: expect.any(String),
    status: 'active',
    scopes: [{ kind: 'folder', folderId: station.id }],
    words: null, // every word of the folder
    deadline: inDays(13),
    startedOn: today,
    minutesPerDay: null,
    reminderTimes: [],
    finalCheck: false,
    adaptive: false,
    milestoneOn: null, // an ordinary goal, not adaptive
    estimatedFinish: null,
    estimatedOn: null,
    finishMovedFrom: null,
    newWords: null, // saved without a checked rule: the first-days spread
    newWordsToday: null,
    memoryMilestone: 0,
    // Saved without asking for one: not an all-word goal (the coach asks for it).
    allWords: false,
    coverageTarget: 0.9, // the default target
  });
});

test('50 cards by 14 days from now: 5 new cards today, with the folder name', () => {
  const station = createFolder(db, '駅', T0);
  addCards(50, station.id);
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station.id }], deadline: inDays(13) },
    T0,
  );
  expect(getGoalProgress(db, 'ja', T0)).toMatchObject({
    places: [{ folderName: '駅', missing: false }],
    placesGone: false,
    counts: { total: 50, notStarted: 50, startedToday: 0, established: 0 },
    plan: { daysLeft: 14, dailyNew: 5, doneToday: 0, status: 'on-track' },
  });
});

test('a folder goal includes its subfolders, and only its own cards', () => {
  const station = createFolder(db, '駅', T0);
  const transfer = createFolder(db, '乗り換え', T0, 'ja', station.id);
  addCards(2, station.id);
  addCards(3, transfer.id);
  addCards(4, null); // Inbox: not part of the goal
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station.id }], deadline: inDays(6) },
    T0,
  );
  expect(getGoalProgress(db, 'ja', T0)!.counts.total).toBe(5);
});

test('an Inbox goal and an all-cards goal count the right cards', () => {
  const station = createFolder(db, '駅', T0);
  addCards(2, station.id);
  addCards(4, null);
  saveGoal(db, 'ja', { scopes: [{ kind: 'folder', folderId: null }], deadline: inDays(6) }, T0);
  expect(getGoalProgress(db, 'ja', T0)).toMatchObject({
    places: [{ scope: { kind: 'folder', folderId: null }, folderName: null, missing: false }],
    counts: { total: 4 },
  });
  saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: inDays(6) }, T0);
  expect(getGoalProgress(db, 'ja', T0)!.counts.total).toBe(6);
});

test('cards studied today count toward today, only if they are new and in the goal', () => {
  const station = createFolder(db, '駅', T0);
  const goalCards = addCards(10, station.id);
  const [other] = addCards(1, null);
  gradeCard(db, goalCards[0].id, 'good', atDay(-1)); // yesterday: started, not today
  gradeCard(db, goalCards[1].id, 'good', T0);
  gradeCard(db, goalCards[2].id, 'again', T0);
  gradeCard(db, goalCards[2].id, 'good', atDay(0, 10)); // answered twice: one card
  gradeCard(db, other.id, 'good', T0); // not in the goal
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station.id }], deadline: inDays(6) },
    T0,
  );

  expect(getGoalProgress(db, 'ja', atDay(0, 11))!.counts).toMatchObject({
    total: 10,
    notStarted: 7,
    startedToday: 2,
  });
});

test("the next day, yesterday's cards no longer count as today's", () => {
  const cards = addCards(10, null);
  saveGoal(db, 'ja', { scopes: [{ kind: 'folder', folderId: null }], deadline: inDays(9) }, T0);
  gradeCard(db, cards[0].id, 'good', T0);
  expect(getGoalProgress(db, 'ja', atDay(1))!.plan.doneToday).toBe(0);
});

test('each learning language has its own goal', () => {
  addCards(5, null, 'ja');
  addCards(5, null, 'en');
  saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: inDays(4) }, T0);
  expect(getGoal(db, 'en')).toBeNull();
  saveGoal(db, 'en', { scopes: [{ kind: 'library' }], deadline: inDays(9) }, T0);
  expect(getGoal(db, 'ja')!.deadline).toBe(inDays(4));
});

test('saving again changes the same goal (one row) and restarts its plan from today', () => {
  addCards(5, null);
  const first = saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: inDays(4) }, T0);
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: null }], deadline: inDays(20) },
    atDay(2),
  );
  expect(getGoal(db, 'ja')).toMatchObject({
    id: first.id,
    scopes: [{ kind: 'folder', folderId: null }],
    deadline: inDays(20),
    startedOn: inDays(2),
  });
  expect(sqlite.prepare('SELECT count(*) AS n FROM study_plans').get()).toEqual({ n: 1 });
  expect(sqlite.prepare('SELECT count(*) AS n FROM study_plan_targets').get()).toEqual({ n: 1 });
});

test('minutes a day, reminder times (sorted, no repeats) and the final check are kept', () => {
  addCards(5, null);
  saveGoal(
    db,
    'ja',
    {
      scopes: [{ kind: 'library' }],
      deadline: inDays(9),
      minutesPerDay: 15,
      reminderTimes: ['18:10', '07:40', '18:10'],
      finalCheck: true,
    },
    T0,
  );
  expect(getGoal(db, 'ja')).toMatchObject({
    minutesPerDay: 15,
    reminderTimes: ['07:40', '18:10'],
    finalCheck: true,
  });
});

test('several places count each card once, even when they overlap', () => {
  const station = createFolder(db, '駅', T0);
  const work = createFolder(db, '仕事', T0);
  addCards(3, station.id);
  addCards(2, work.id);
  addCards(4, null);
  saveGoal(
    db,
    'ja',
    {
      scopes: [
        { kind: 'folder', folderId: station.id },
        { kind: 'folder', folderId: work.id },
      ],
      deadline: inDays(6),
    },
    T0,
  );
  expect(getGoalProgress(db, 'ja', T0)!.counts.total).toBe(5);
  saveGoal(
    db,
    'ja',
    {
      scopes: [{ kind: 'library' }, { kind: 'folder', folderId: station.id }],
      deadline: inDays(6),
    },
    T0,
  );
  expect(getGoalProgress(db, 'ja', T0)!.counts.total).toBe(9);
});

describe('pause, resume and end', () => {
  test('a paused goal keeps its numbers but raises no daily limit; resuming restarts the plan today', () => {
    addCards(60, null);
    saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: inDays(1) }, T0);
    pauseGoal(db, 'ja', T0);
    expect(getGoal(db, 'ja')!.status).toBe('paused');
    expect(newCardsPerDay(db, 'ja', T0)).toBe(NEW_CARDS_PER_DAY);

    resumeGoal(db, 'ja', atDay(1));
    expect(getGoal(db, 'ja')).toMatchObject({ status: 'active', startedOn: inDays(1) });
    expect(newCardsPerDay(db, 'ja', atDay(1))).toBe(60);
  });

  test('saving a paused goal makes it active again', () => {
    addCards(5, null);
    saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: inDays(4) }, T0);
    pauseGoal(db, 'ja', T0);
    saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: inDays(6) }, T0);
    expect(getGoal(db, 'ja')!.status).toBe('active');
  });

  test('ending before the deadline cancels it, after the deadline marks it ended; both stay as history', () => {
    addCards(5, null);
    saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: inDays(4) }, T0);
    endGoal(db, 'ja', atDay(2));
    saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: inDays(4) }, atDay(3));
    endGoal(db, 'ja', atDay(5));
    expect(getGoal(db, 'ja')).toBeNull();
    expect(
      sqlite
        .prepare('SELECT status FROM study_plans ORDER BY created_at')
        .all()
        .map((r) => r.status),
    ).toEqual(['cancelled', 'ended']);
  });

  test('pausing, resuming or ending without a goal does nothing', () => {
    expect(() => {
      pauseGoal(db, 'ja', T0);
      resumeGoal(db, 'ja', T0);
      endGoal(db, 'ja', T0);
    }).not.toThrow();
    expect(getGoal(db, 'ja')).toBeNull();
  });
});

describe('rejected goals', () => {
  test('a place without cards: goal/no-cards', () => {
    const empty = createFolder(db, '空', T0);
    const save = () =>
      saveGoal(
        db,
        'ja',
        { scopes: [{ kind: 'folder', folderId: empty.id }], deadline: inDays(5) },
        T0,
      );
    expect(errorCode(save)).toBe('goal/no-cards');
    expect(getGoal(db, 'ja')).toBeNull();
  });

  test('a deadline before today: goal/deadline-past; today itself is fine', () => {
    addCards(3, null);
    const scope = { kind: 'library' } as const;
    expect(errorCode(() => saveGoal(db, 'ja', { scopes: [scope], deadline: inDays(-1) }, T0))).toBe(
      'goal/deadline-past',
    );
    expect(
      errorCode(() => saveGoal(db, 'ja', { scopes: [scope], deadline: 'next week' }, T0)),
    ).toBe('goal/deadline-past');
    expect(errorCode(() => saveGoal(db, 'ja', { scopes: [scope], deadline: today }, T0))).toBe(
      'no error',
    );
  });

  test('a deleted folder: folder/not-found', () => {
    const gone = createFolder(db, '駅', T0);
    addCards(2, gone.id);
    deleteFolder(db, gone.id, T0);
    const save = () =>
      saveGoal(
        db,
        'ja',
        { scopes: [{ kind: 'folder', folderId: gone.id }], deadline: inDays(5) },
        T0,
      );
    expect(errorCode(save)).toBe('folder/not-found');
  });
});

test("deleting the goal's folder later keeps the goal, marked as having no place left", () => {
  const station = createFolder(db, '駅', T0);
  addCards(2, station.id);
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station.id }], deadline: inDays(5) },
    T0,
  );
  deleteFolder(db, station.id, T0);
  expect(getGoalProgress(db, 'ja', T0)).toMatchObject({
    placesGone: true,
    places: [{ missing: true, folderName: null }],
    counts: { total: 0 },
  });
});

test('one deleted place of several: the others still count, and the goal is not gone', () => {
  const station = createFolder(db, '駅', T0);
  const work = createFolder(db, '仕事', T0);
  addCards(2, station.id);
  addCards(3, work.id);
  saveGoal(
    db,
    'ja',
    {
      scopes: [
        { kind: 'folder', folderId: station.id },
        { kind: 'folder', folderId: work.id },
      ],
      deadline: inDays(5),
    },
    T0,
  );
  deleteFolder(db, station.id, T0);
  expect(getGoalProgress(db, 'ja', T0)).toMatchObject({ placesGone: false, counts: { total: 3 } });
});

test('a damaged plan row (not a real day) reads as no goal instead of breaking Today', () => {
  addCards(2, null);
  saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: inDays(5) }, T0);
  sqlite.prepare("UPDATE study_plans SET deadline = '2026-02-30'").run();
  expect(getGoalProgress(db, 'ja', T0)).toBeNull();
});

test('ending a goal keeps every card and its progress', () => {
  const cards = addCards(3, null);
  gradeCard(db, cards[0].id, 'good', T0);
  const before = getProgress(db, cards[0].id, T0);
  saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: inDays(5) }, T0);
  endGoal(db, 'ja', T0);
  expect(getGoal(db, 'ja')).toBeNull();
  expect(cards.map((c) => getCard(db, c.id)?.term)).toEqual(['語0', '語1', '語2']);
  expect(getProgress(db, cards[0].id, T0)).toEqual(before);
});

describe('the daily new-card limit', () => {
  test('without a goal it is the usual limit', () => {
    addCards(30, null);
    expect(newCardsPerDay(db, 'ja', T0)).toBe(NEW_CARDS_PER_DAY);
    expect(getDueCards(db, { kind: 'library' }, 'ja', T0)).toHaveLength(NEW_CARDS_PER_DAY);
  });

  test('a goal needing more new cards a day raises it, so Today offers them', () => {
    addCards(60, null);
    saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: inDays(1) }, T0); // 60 over 2 days
    expect(newCardsPerDay(db, 'ja', T0)).toBe(30);
    expect(getDueCards(db, { kind: 'library' }, 'ja', T0)).toHaveLength(30);
  });

  test('a goal needing fewer: its own share, no usual allowance on top (unified study)', () => {
    addCards(30, null);
    saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: inDays(29) }, T0);
    // 30 cards over the 24 days for new cards (the last fifth of 30 days is review only).
    expect(newCardsPerDay(db, 'ja', T0)).toBe(2);
    expect(getDueCards(db, { kind: 'library' }, 'ja', T0)).toHaveLength(2);
  });
});

test('the form preview shows the daily number before saving, without saving', () => {
  addCards(50, null);
  expect(
    previewDailyNew(db, 'ja', { scopes: [{ kind: 'library' }], deadline: inDays(13) }, T0),
  ).toEqual({ total: 50, dailyNew: 5 });
  expect(getGoal(db, 'ja')).toBeNull();
});

describe('the memorization target (90%, 95% or 100% of the words)', () => {
  const save = (target?: 0.9 | 0.95 | 1, deadline = inDays(30)) =>
    saveGoal(
      db,
      'ja',
      {
        scopes: [{ kind: 'library' }],
        deadline,
        ...(target === undefined ? {} : { coverageTarget: target }),
      },
      T0,
    );

  test('a new goal aims at 90% unless another target is chosen', () => {
    addCards(3);
    expect(save().coverageTarget).toBe(0.9);
    expect(getGoal(db, 'ja')!.coverageTarget).toBe(0.9);
  });

  test.each([0.95, 1] as const)('a chosen %p target is saved and read back', (target) => {
    addCards(3);
    save(target);
    expect(getGoal(db, 'ja')!.coverageTarget).toBe(target);
  });

  test('an edit that leaves the target out keeps the chosen one', () => {
    addCards(3);
    save(0.95);
    save(undefined, inDays(40));
    expect(getGoal(db, 'ja')).toMatchObject({ coverageTarget: 0.95, deadline: inDays(40) });
  });

  test('the target can be changed back to 90%', () => {
    addCards(3);
    save(1);
    save(0.9);
    expect(getGoal(db, 'ja')!.coverageTarget).toBe(0.9);
  });

  test("changing the target keeps the goal's progress", () => {
    const [word] = addCards(3);
    save();
    gradeCard(db, word.id, 'good', atDay(0, 10));
    const before = getProgress(db, word.id);
    save(1);
    expect(getProgress(db, word.id)).toEqual(before);
  });

  test('any other target is refused', () => {
    addCards(3);
    expect(() =>
      saveGoal(
        db,
        'ja',
        // A programming error the type forbids; checked anyway.
        { scopes: [{ kind: 'library' }], deadline: inDays(30), coverageTarget: 0.8 as 0.9 },
        T0,
      ),
    ).toThrow();
    expect(getGoal(db, 'ja')).toBeNull();
  });

  test('a target edited by hand to something else reads as 90%', () => {
    addCards(3);
    save(0.95);
    sqlite.prepare('UPDATE study_plans SET coverage_target = 80').run();
    expect(getGoal(db, 'ja')!.coverageTarget).toBe(0.9);
  });
});
