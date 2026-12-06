// Phase 7B P7: a goal's final check, against a real SQLite database. Requirements (plan P7):
// offered from the goal's last day when turned on; one pass through every goal card; the
// result ("recalled 42 of 50") comes from the answers recorded with the check's session;
// turned off, it leaves no trace.
import type { DatabaseSync } from 'node:sqlite';

import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, deleteCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { gradeCard } from '@/features/study/reviewService';
import {
  endSession,
  loadSession,
  saveSessionProgress,
  type SessionProgress,
} from '@/features/study/studySessionService';

import { finalCheckOpen, getFinalCheckCards, getFinalCheckResult } from './finalCheckService';
import { addDays, toDayKey } from './goalPlan';
import { getGoal, pauseGoal, saveGoal } from './goalService';

let db: Db;
let sqlite: DatabaseSync;
const T0 = new Date(2026, 11, 4, 9, 0);
const today = toDayKey(T0);
const atDay = (n: number, hour = 9, minute = 0) => new Date(2026, 11, 4 + n, hour, minute);

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
  added = 0;
});

/** Cards added one minute apart, in this order (each call continues after the last). */
let added = 0;
const addCards = (terms: string[], folderId: string | null = null) =>
  terms.map((term) =>
    createCard(db, { term, folderId }, new Date(T0.getTime() - 3_600_000 + added++ * 60_000)),
  );

function goalWithCheck(deadlineIn = 3, finalCheck = true) {
  return saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'library' }], deadline: addDays(today, deadlineIn), finalCheck },
    T0,
  );
}

function checkSession(
  planId: string,
  cardIds: string[],
  over: Partial<SessionProgress> = {},
): SessionProgress {
  return {
    id: 'check-1',
    language: 'ja',
    scope: { kind: 'library' },
    mode: 'due',
    purpose: 'final-check',
    planId,
    timeLimitSec: null,
    startedAt: atDay(3, 8),
    cardIds,
    position: 0,
    elapsedMs: 0,
    ...over,
  };
}

describe('when the final check is offered', () => {
  test("from the goal's last day on, only when turned on and the goal is active", () => {
    addCards(['改札']);
    const goal = goalWithCheck(3);
    expect(finalCheckOpen(goal, atDay(2))).toBe(false);
    expect(finalCheckOpen(goal, atDay(3, 0, 1))).toBe(true);
    expect(finalCheckOpen(goal, atDay(4))).toBe(true);
    expect(finalCheckOpen({ ...goal, finalCheck: false }, atDay(3))).toBe(false);
    pauseGoal(db, 'ja', T0);
    expect(finalCheckOpen(getGoal(db, 'ja')!, atDay(3))).toBe(false);
  });
});

describe('the cards checked', () => {
  test('every goal card once, oldest added first, even with overlapping places', () => {
    const station = createFolder(db, '駅', T0);
    const cards = addCards(['改札', '切符', 'ホーム'], station.id);
    addCards(['天気']);
    const goal = saveGoal(
      db,
      'ja',
      {
        scopes: [{ kind: 'folder', folderId: station.id }, { kind: 'library' }],
        deadline: today,
        finalCheck: true,
      },
      T0,
    );
    const ids = getFinalCheckCards(db, 'ja', goal.id).map((c) => c.term);
    expect(ids).toEqual(['改札', '切符', 'ホーム', '天気']);
    expect(new Set(ids).size).toBe(4);
    deleteCard(db, cards[1].id, T0);
    expect(getFinalCheckCards(db, 'ja', goal.id).map((c) => c.term)).toEqual([
      '改札',
      'ホーム',
      '天気',
    ]);
  });

  test('a check for a goal that is no longer current has no cards', () => {
    addCards(['改札']);
    const goal = goalWithCheck();
    expect(getFinalCheckCards(db, 'ja', goal.id)).toHaveLength(1);
    expect(getFinalCheckCards(db, 'ja', 'some-old-plan')).toEqual([]);
  });

  test('the order is by when cards were added, not by how they are stored', () => {
    createCard(db, { term: '後' }, new Date(T0.getTime() - 60_000));
    createCard(db, { term: '先' }, new Date(T0.getTime() - 3_600_000));
    const goal = goalWithCheck();
    expect(getFinalCheckCards(db, 'ja', goal.id).map((c) => c.term)).toEqual(['先', '後']);
  });
});

describe('the result', () => {
  test('without a check there is no result', () => {
    addCards(['改札']);
    expect(getFinalCheckResult(db, goalWithCheck().id)).toBeNull();
  });

  test('recalled = first answer in the check was not Again; it is finished once every card is answered and the session ended', () => {
    const [a, b, c] = addCards(['改札', '切符', 'ホーム']);
    const goal = goalWithCheck();
    const session = checkSession(goal.id, [a.id, b.id, c.id]);
    saveSessionProgress(db, session, false, atDay(3, 8));
    gradeCard(db, a.id, 'good', atDay(3, 8, 1), session.id);
    gradeCard(db, b.id, 'again', atDay(3, 8, 2), session.id);
    gradeCard(db, b.id, 'good', atDay(3, 8, 3), session.id); // a later answer does not change it
    expect(getFinalCheckResult(db, goal.id)).toEqual({
      total: 3,
      checked: 2,
      recalled: 1,
      finished: false,
    });

    gradeCard(db, c.id, 'hard', atDay(3, 8, 4), session.id);
    expect(getFinalCheckResult(db, goal.id)!.finished).toBe(false); // session not ended yet
    saveSessionProgress(db, { ...session, position: 3 }, true, atDay(3, 8, 5));
    expect(getFinalCheckResult(db, goal.id)).toEqual({
      total: 3,
      checked: 3,
      recalled: 2,
      finished: true,
    });
  });

  test('answers outside the check (other sessions, or before it) do not count', () => {
    const [a, b] = addCards(['改札', '切符']);
    const goal = goalWithCheck();
    gradeCard(db, a.id, 'again', atDay(2), 'normal-session');
    gradeCard(db, b.id, 'again', atDay(2));
    const session = checkSession(goal.id, [a.id, b.id]);
    saveSessionProgress(db, session, false, atDay(3, 8));
    gradeCard(db, a.id, 'good', atDay(3, 8, 1), session.id);
    expect(getFinalCheckResult(db, goal.id)).toMatchObject({ checked: 1, recalled: 1 });
  });

  test('a check closed partway is not finished', () => {
    const [a, b] = addCards(['改札', '切符']);
    const goal = goalWithCheck();
    const session = checkSession(goal.id, [a.id, b.id]);
    saveSessionProgress(db, session, false, atDay(3, 8));
    gradeCard(db, a.id, 'good', atDay(3, 8, 1), session.id);
    endSession(db, session.id, atDay(3, 8, 2));
    expect(getFinalCheckResult(db, goal.id)).toEqual({
      total: 2,
      checked: 1,
      recalled: 1,
      finished: false,
    });
  });

  test('an interrupted check resumes as the same final check', () => {
    const [a, b] = addCards(['改札', '切符']);
    const goal = goalWithCheck();
    saveSessionProgress(
      db,
      checkSession(goal.id, [a.id, b.id], { position: 1 }),
      false,
      atDay(3, 8),
    );
    expect(loadSession(db, 'check-1')!.session).toMatchObject({
      purpose: 'final-check',
      planId: goal.id,
      position: 1,
    });
  });

  test('a new check replaces the earlier result', () => {
    const [a] = addCards(['改札']);
    const goal = goalWithCheck();
    const first = checkSession(goal.id, [a.id]);
    saveSessionProgress(db, first, true, atDay(3, 8));
    gradeCard(db, a.id, 'again', atDay(3, 8, 1), first.id);
    const second = checkSession(goal.id, [a.id], { id: 'check-2', startedAt: atDay(3, 9) });
    saveSessionProgress(db, second, true, atDay(3, 9));
    gradeCard(db, a.id, 'good', atDay(3, 9, 1), second.id);
    expect(getFinalCheckResult(db, goal.id)).toMatchObject({ recalled: 1, checked: 1 });
  });
});

test('answers keep the session they were given in', () => {
  const [a] = addCards(['改札']);
  gradeCard(db, a.id, 'good', T0, 's-123');
  gradeCard(db, a.id, 'good', atDay(1));
  expect(sqlite.prepare('SELECT session_id FROM review_logs ORDER BY reviewed_at').all()).toEqual([
    { session_id: 's-123' },
    { session_id: null },
  ]);
});

test('turned off, it leaves no trace: no check sessions, and normal sessions belong to no goal', () => {
  const [a] = addCards(['改札']);
  const goal = goalWithCheck(0, false);
  expect(finalCheckOpen(goal, T0)).toBe(false);
  saveSessionProgress(
    db,
    { ...checkSession(goal.id, [a.id]), purpose: 'study', planId: null },
    true,
    T0,
  );
  expect(sqlite.prepare('SELECT purpose, plan_id FROM study_sessions').all()).toEqual([
    { purpose: 'study', plan_id: null },
  ]);
  expect(getFinalCheckResult(db, goal.id)).toBeNull();
});
