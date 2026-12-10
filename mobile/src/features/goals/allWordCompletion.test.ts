// All-word goals (P4b, approved 2026-12-09/10), against a real SQLite database with the real
// migrations and FSRS (real answer sequences through gradeCard). Requirements:
// - "memorized at least once": some answer left the word in FSRS's Review stage with stability
//   ≥ 21 days (recall is 100% right after an answer); forgetting later doesn't undo it; a word
//   studied but never that far hasn't; deleted words are not counted;
// - complete when every word has been memorized at least once AND at least 95% are memorized
//   now; 90% and 95% stay milestones of words memorized now;
// - goals saved before keep their meaning (100% = every word on the same day) until edited; an
//   edit keeps words, progress and history; never completed retroactively (checked from now).
import type { DatabaseSync } from 'node:sqlite';

import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, deleteCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { isMemoryEstablished } from '@/features/study/memory';
import { getProgress, gradeCard } from '@/features/study/reviewService';

import {
  allWordMilestoneOf,
  checkGoalCompletion,
  countMemorizedOnce,
  milestoneOf,
} from './completionService';
import { addDays, toDayKey } from './goalPlan';
import { listAnswerStages, listStartedProgress } from './goalRepository';
import { getGoal, saveGoal } from './goalService';
import { memorizedOnce } from './memorizedOnce';

let db: Db;
let sqlite: DatabaseSync;
let folder: string;
const DAY = 86_400_000;
const START = new Date(2026, 6, 1, 9, 0);

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
  folder = createFolder(db, '駅', START).id;
});

const addWords = (n: number, prefix = '駅') =>
  Array.from({ length: n }, (_, i) =>
    createCard(db, { term: `${prefix}${i}`, folderId: folder }, START),
  ).map((c) => c.id);

/** "Good" each time the words are due, until memorized (all together); the moment it happened. */
function memorize(ids: string[], from = START): Date {
  let now = from;
  for (let i = 0; i < 20; i++) {
    for (const id of ids) gradeCard(db, id, 'good', now);
    const p = getProgress(db, ids[0], now);
    if (p.state === 2 && p.stability >= 21) return now;
    now = new Date(Math.max(p.due.getTime(), now.getTime() + 60_000));
  }
  throw new Error('never memorized');
}

const once = () => memorizedOnce(listAnswerStages(db, 'ja'), listStartedProgress(db, 'ja'));

describe('memorized at least once, from the answer history', () => {
  test('a word answered until memorized counts; one only started does not', () => {
    const [a, b] = addWords(2);
    memorize([a]);
    gradeCard(db, b, 'good', START);
    expect([...once()].sort()).toEqual([a]);
  });

  test('forgetting later (Again, relearning) does not undo it', () => {
    const [a] = addWords(1);
    const at = memorize([a]);
    const later = new Date(at.getTime() + 40 * DAY);
    gradeCard(db, a, 'again', later);
    expect(getProgress(db, a, later).state).toBe(3); // relearning now
    expect(isMemoryEstablished(getProgress(db, a, later), later)).toBe(false);
    expect(once().has(a)).toBe(true);
  });

  test('a word that was in Review with short stability, then forgotten, has not', () => {
    const [a] = addWords(1);
    // First steps to Review (stability of a few days), then forgotten: never ≥ 21 days.
    let now = START;
    for (let i = 0; i < 3 && getProgress(db, a, now).state !== 2; i++) {
      gradeCard(db, a, 'good', now);
      now = new Date(Math.max(getProgress(db, a, now).due.getTime(), now.getTime() + 60_000));
    }
    const p = getProgress(db, a, now);
    expect(p.state).toBe(2);
    expect(p.stability).toBeLessThan(21);
    gradeCard(db, a, 'again', now);
    expect(once().has(a)).toBe(false);
  });

  test('memorized, forgotten, then answered again many times: still counts once', () => {
    const [a] = addWords(1);
    const at = memorize([a]);
    let now = new Date(at.getTime() + 30 * DAY);
    gradeCard(db, a, 'again', now);
    for (let i = 0; i < 3; i++) {
      now = new Date(now.getTime() + 600_000);
      gradeCard(db, a, 'good', now);
    }
    expect(once().has(a)).toBe(true);
  });

  test('deleted words are not counted', () => {
    const [a] = addWords(1);
    memorize([a]);
    deleteCard(db, a, START);
    expect(once().has(a)).toBe(false);
  });

  test('a word memorized now counts even without saved answers (progress older than the history)', () => {
    expect([...memorizedOnce([], [{ cardId: 'z', state: 2, stability: 40 }])]).toEqual(['z']);
    expect([...memorizedOnce([], [{ cardId: 'z', state: 2, stability: 10 }])]).toEqual([]);
  });

  test('the stage an answer left is read in answer order, even for answers in the same moment', () => {
    // A word's answers saved in order; the rule reads each answer's next one (pure check).
    const result = memorizedOnce(
      [
        { cardId: 'x', stability: 25, stateBefore: 2 }, // left in Relearning (next says 3)
        { cardId: 'x', stability: 2, stateBefore: 3 },
        { cardId: 'y', stability: 30, stateBefore: 1 }, // last answer: stage now is Review
      ],
      [
        { cardId: 'x', state: 3, stability: 2 },
        { cardId: 'y', state: 2, stability: 30 },
      ],
    );
    expect([...result]).toEqual(['y']);
  });
});

describe('completion of an all-word goal', () => {
  test('every word once and at least 95% now: complete; 100% now is not needed', () => {
    expect(allWordMilestoneOf(95, 100, 100)).toBe(100);
    expect(allWordMilestoneOf(19, 20, 20)).toBe(100);
    // Every word once but only 94% now: the 90% milestone, not complete.
    expect(allWordMilestoneOf(94, 100, 100)).toBe(90);
    // 99% now but one word never memorized: not complete.
    expect(allWordMilestoneOf(99, 99, 100)).toBe(95);
    expect(allWordMilestoneOf(0, 0, 0)).toBe(0);
    // A goal saved before: 100% only when every word is memorized on the same day.
    expect(milestoneOf(99, 100)).toBe(95);
  });

  const saveAllWords = (now: Date) =>
    saveGoal(
      db,
      'ja',
      {
        scopes: [{ kind: 'folder', folderId: folder }],
        deadline: null,
        adaptive: true,
        minutesPerDay: 15,
        coverageTarget: 1,
        allWords: true,
      },
      now,
    );

  test('a goal whose words were all memorized once, one forgotten now, completes at 95%', () => {
    const ids = addWords(20);
    const at = memorize(ids);
    const now = new Date(at.getTime() + DAY);
    // One word forgotten: 19 of 20 (95%) memorized now, all 20 memorized once.
    gradeCard(db, ids[0], 'again', now);
    saveAllWords(now);
    expect(countMemorizedOnce(db, 'ja', getGoal(db, 'ja')!)).toBe(20);
    expect(checkGoalCompletion(db, 'ja', now)).toBe(100);
    const row = sqlite.prepare('SELECT status, ended_at FROM study_plans').get() as {
      status: string;
      ended_at: number;
    };
    expect(row.status).toBe('completed');
    // Completed now, when checked: never dated back to when the words were memorized.
    expect(row.ended_at).toBe(now.getTime());
  });

  test('95% memorized now but a word never memorized: not complete', () => {
    const ids = addWords(20);
    const at = memorize(ids.slice(1));
    gradeCard(db, ids[0], 'good', at); // started, never memorized
    saveAllWords(at);
    expect(checkGoalCompletion(db, 'ja', at)).toBe(95);
    expect(getGoal(db, 'ja')?.status).toBe('active');
  });

  test('a goal saved before keeps its meaning: 95% now is a milestone, not completion', () => {
    const ids = addWords(20);
    const at = memorize(ids);
    const now = new Date(at.getTime() + DAY);
    gradeCard(db, ids[0], 'again', now);
    saveGoal(
      db,
      'ja',
      { scopes: [{ kind: 'folder', folderId: folder }], deadline: addDays(toDayKey(now), 30) },
      now,
    );
    expect(getGoal(db, 'ja')?.allWords).toBe(false);
    expect(checkGoalCompletion(db, 'ja', now)).toBe(95);
    expect(getGoal(db, 'ja')?.status).toBe('active');
  });

  test('editing an old goal into an all-word goal keeps its words, progress and history', () => {
    const ids = addWords(20);
    const at = memorize(ids.slice(0, 10));
    saveGoal(
      db,
      'ja',
      { scopes: [{ kind: 'folder', folderId: folder }], deadline: addDays(toDayKey(at), 30) },
      at,
    );
    const logs = () => sqlite.prepare('SELECT * FROM review_logs ORDER BY rowid').all();
    const states = () => sqlite.prepare('SELECT * FROM review_states ORDER BY card_id').all();
    const [logsBefore, statesBefore] = [logs(), states()];
    const id = getGoal(db, 'ja')!.id;
    const edited = saveAllWords(new Date(at.getTime() + DAY));
    expect(edited.id).toBe(id);
    expect(edited.allWords).toBe(true);
    expect(logs()).toEqual(logsBefore);
    expect(states()).toEqual(statesBefore);
    // An edit that leaves the kind out keeps it.
    const again = saveGoal(
      db,
      'ja',
      {
        scopes: [{ kind: 'folder', folderId: folder }],
        deadline: null,
        adaptive: true,
        minutesPerDay: 20,
      },
      new Date(at.getTime() + 2 * DAY),
    );
    expect(again.allWords).toBe(true);
  });
});
