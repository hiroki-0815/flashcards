// Task 4.3: an answer moves the card's progress on and is kept in the history.
// Real SQLite database with the real migrations.
import type { DatabaseSync } from 'node:sqlite';

import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, deleteCard, moveCard, updateCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { setMemoryTarget } from '@/features/settings/settingsService';
import { isAppError } from '@/lib/errors';

import { getLastGrades, gradeCard, getProgress } from './reviewService';
import { countReviewLogs } from './reviewStateRepository';

let db: Db;
let sqlite: DatabaseSync;
const T0 = new Date(Date.UTC(2026, 11, 3, 8));
const T1 = new Date(Date.UTC(2026, 11, 3, 9));
const T2 = new Date(Date.UTC(2026, 11, 5, 9));

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
});

const logsOf = (cardId: string) =>
  sqlite
    .prepare(
      'SELECT rating, state_before, reviewed_at FROM review_logs WHERE card_id = ? ORDER BY reviewed_at',
    )
    .all(cardId);
const stateRow = (cardId: string) =>
  sqlite.prepare('SELECT * FROM review_states WHERE card_id = ?').get(cardId);

test('an answer saves the new progress and one history row', () => {
  const card = createCard(db, { term: '改札' }, T0);
  const progress = gradeCard(db, card.id, 'good', T1);

  expect(getProgress(db, card.id)).toEqual(progress);
  expect(progress).toMatchObject({ reps: 1, lastReview: T1 });
  expect(progress.due.getTime()).toBeGreaterThan(T1.getTime());
  expect(logsOf(card.id)).toEqual([{ rating: 3, state_before: 0, reviewed_at: T1.getTime() }]);
});

test('every try is counted: one history row per answer, in order', () => {
  const card = createCard(db, { term: '改札' }, T0);
  gradeCard(db, card.id, 'again', T1);
  gradeCard(db, card.id, 'good', new Date(T1.getTime() + 600_000));
  gradeCard(db, card.id, 'easy', T2);

  expect(countReviewLogs(db, card.id)).toBe(3);
  expect(getProgress(db, card.id).reps).toBe(3);
  expect(logsOf(card.id).map((l) => (l as { rating: number }).rating)).toEqual([1, 3, 4]);
});

test("answers for one card never change another card's progress", () => {
  const a = createCard(db, { term: '改札' }, T0);
  const b = createCard(db, { term: '駅' }, T0);
  const before = stateRow(b.id);
  gradeCard(db, a.id, 'good', T1);
  expect(stateRow(b.id)).toEqual(before);
  expect(countReviewLogs(db, b.id)).toBe(0);
});

test('a deleted or unknown card cannot be graded, and nothing is written', () => {
  const card = createCard(db, { term: '改札' }, T0);
  deleteCard(db, card.id, T1);
  const before = stateRow(card.id);
  for (const id of [card.id, 'missing']) {
    let error: unknown;
    try {
      gradeCard(db, id, 'good', T2);
    } catch (e) {
      error = e;
    }
    expect(isAppError(error, 'card/not-found')).toBe(true);
  }
  expect(stateRow(card.id)).toEqual(before);
  expect(countReviewLogs(db, card.id)).toBe(0);
});

test('all or nothing: if the history cannot be written, progress does not move', () => {
  const card = createCard(db, { term: '改札' }, T0);
  const before = stateRow(card.id);
  sqlite.exec('DROP TABLE review_logs'); // simulate a failing history write
  expect(() => gradeCard(db, card.id, 'good', T1)).toThrow();
  expect(stateRow(card.id)).toEqual(before);
});

test('a card with no progress row (should not happen) gets one instead of failing', () => {
  const card = createCard(db, { term: '改札' }, T0);
  sqlite.prepare('DELETE FROM review_states WHERE card_id = ?').run(card.id);
  expect(gradeCard(db, card.id, 'good', T1).reps).toBe(1);
  expect(getProgress(db, card.id).reps).toBe(1);
});

test('progress and history survive editing, moving and deleting the card', () => {
  const folder = createFolder(db, '駅', T0);
  const card = createCard(db, { term: '改札' }, T0);
  gradeCard(db, card.id, 'good', T1);
  const progress = stateRow(card.id);

  updateCard(db, card.id, { meaning: 'ticket gate' }, T2);
  moveCard(db, card.id, folder.id, T2);
  expect(stateRow(card.id)).toEqual(progress);

  deleteCard(db, card.id, T2); // soft delete: history kept for sync and undo
  expect(countReviewLogs(db, card.id)).toBe(1);
  expect(stateRow(card.id)).toEqual(progress);
});

describe('the last answer given to each card', () => {
  test('a card never answered has none', () => {
    const card = createCard(db, { term: '改札' }, T0);
    expect(getLastGrades(db, 'ja').has(card.id)).toBe(false);
  });

  test('the most recent answer wins, not the first or the best', () => {
    const card = createCard(db, { term: '改札' }, T0);
    gradeCard(db, card.id, 'easy', T1);
    gradeCard(db, card.id, 'again', T2);
    expect(getLastGrades(db, 'ja').get(card.id)).toBe('again');
  });

  test('answers are told apart per card', () => {
    const a = createCard(db, { term: '改札' }, T0);
    const b = createCard(db, { term: '駅' }, T0);
    gradeCard(db, a.id, 'hard', T1);
    gradeCard(db, b.id, 'good', T1);
    gradeCard(db, a.id, 'easy', T2);
    const grades = getLastGrades(db, 'ja');
    expect([grades.get(a.id), grades.get(b.id)]).toEqual(['easy', 'good']);
  });

  test('two answers at the same moment: the one given last wins', () => {
    const card = createCard(db, { term: '改札' }, T0);
    gradeCard(db, card.id, 'again', T1);
    gradeCard(db, card.id, 'good', T1);
    expect(getLastGrades(db, 'ja').get(card.id)).toBe('good');
  });

  test('each learning language only has its own cards', () => {
    const ja = createCard(db, { term: '改札' }, T0);
    const en = createCard(db, { term: 'gate', language: 'en' }, T0);
    gradeCard(db, ja.id, 'good', T1);
    gradeCard(db, en.id, 'hard', T1);
    expect([...getLastGrades(db, 'ja').keys()]).toEqual([ja.id]);
  });
});

describe('memory target (Phase 7B P2)', () => {
  /** Answers Good on time three times, then returns the gap the next Good gives. */
  const nextGap = (cardId: string) => {
    let now = T1;
    for (let i = 0; i < 3; i++) {
      const p = gradeCard(db, cardId, 'good', now);
      now = p.due > now ? p.due : now;
    }
    return gradeCard(db, cardId, 'good', now).due.getTime() - now.getTime();
  };

  test('answers use the chosen target: high brings cards back sooner', () => {
    const a = createCard(db, { term: '改札' }, T0);
    const standardGap = nextGap(a.id);
    setMemoryTarget(db, 'high');
    const b = createCard(db, { term: '乗り換え' }, T0);
    expect(nextGap(b.id)).toBeLessThan(standardGap);
  });

  test('changing the target keeps every card\'s progress and due date as they are', () => {
    const card = createCard(db, { term: '改札' }, T0);
    gradeCard(db, card.id, 'good', T1);
    gradeCard(db, card.id, 'good', T2);
    const before = getProgress(db, card.id);
    const logs = logsOf(card.id);
    setMemoryTarget(db, 'high');
    expect(getProgress(db, card.id)).toEqual(before);
    expect(logsOf(card.id)).toEqual(logs);
  });
});
