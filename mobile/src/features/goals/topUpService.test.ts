// Phase 7B P5: the deadline top-up in today's study, against a real SQLite database.
// Requirements: in an active goal's last 3 days its weak cards join today's cards (not cards
// outside the goal, not while paused); answering one moves it on normally and does not bring
// in a replacement the same day; the daily minutes are respected; cards and progress are
// never changed by the top-up itself.
import type { DatabaseSync } from 'node:sqlite';

import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { getProgress, gradeCard } from '@/features/study/reviewService';
import { getDueCards, getStudyCards } from '@/features/study/studyQueueService';

import { addDays, toDayKey } from './goalPlan';
import { pauseGoal, saveGoal } from './goalService';
import { getTopUpCardIds } from './topUpService';

let db: Db;
let sqlite: DatabaseSync;
const DAY = 86_400_000;
const SET = new Date(2026, 11, 4, 9, 0); // goal set Dec 4
const NOW = new Date(2026, 11, 16, 9, 0); // Dec 16: deadline Dec 18 is 3 days away (incl.)
const deadline = addDays(toDayKey(NOW), 2);

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
});

/** A studied card whose memory is weak by the deadline and that is not due until after it. */
function weakCard(term: string, folderId: string | null, stability = 3) {
  const card = createCard(db, { term, folderId }, SET);
  gradeCard(db, card.id, 'good', SET);
  sqlite
    .prepare(
      'UPDATE review_states SET state = 2, stability = ?, last_review = ?, due = ? WHERE card_id = ?',
    )
    .run(stability, NOW.getTime() - 20 * DAY, NOW.getTime() + 10 * DAY, card.id);
  return card;
}

const ids = (cards: { id: string }[]) => cards.map((c) => c.id);

test("in the last days, the goal's weak cards join today's cards; cards outside the goal do not", () => {
  const station = createFolder(db, '駅', SET);
  const a = weakCard('改札', station.id, 2);
  weakCard('乗り換え', station.id, 4);
  weakCard('切符', station.id, 3);
  weakCard('天気', null); // outside the goal (Inbox)
  saveGoal(db, 'ja', { scopes: [{ kind: 'folder', folderId: station.id }], deadline }, SET);

  // 3 weak over 3 days: 1 today, the weakest.
  expect(getTopUpCardIds(db, 'ja', NOW)).toEqual([a.id]);
  expect(ids(getDueCards(db, { kind: 'library' }, 'ja', NOW))).toEqual([a.id]);
  expect(ids(getDueCards(db, { kind: 'folder', folderId: null }, 'ja', NOW))).toEqual([]);
  // Studying all cards: the brought-forward card comes before cards due sooner than it.
  const strong = weakCard('駅', station.id, 300);
  sqlite
    .prepare('UPDATE review_states SET due = ? WHERE card_id = ?')
    .run(NOW.getTime() + 5 * DAY, strong.id);
  expect(getTopUpCardIds(db, 'ja', NOW)).toEqual([a.id]);
  expect(
    ids(getStudyCards(db, { kind: 'folder', folderId: station.id }, 'ja', NOW)).slice(0, 2),
  ).toEqual([a.id, strong.id]);
});

test('before the last 3 days, or with a paused goal, nothing is brought forward', () => {
  weakCard('改札', null);
  saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline }, SET);
  expect(getTopUpCardIds(db, 'ja', new Date(NOW.getTime() - DAY))).toEqual([]);
  expect(getTopUpCardIds(db, 'ja', NOW)).toHaveLength(1);
  pauseGoal(db, 'ja', NOW);
  expect(getTopUpCardIds(db, 'ja', NOW)).toEqual([]);
});

test('answering a brought-forward card moves it on and does not bring in another today', () => {
  const weak = ['改札', '乗り換え', '切符', '駅員', '終電', '始発'].map((t, i) =>
    weakCard(t, null, 2 + i),
  );
  saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline }, SET);
  const today = getTopUpCardIds(db, 'ja', NOW);
  expect(today).toEqual([weak[0].id, weak[1].id]); // 6 over 3 days

  const before = getProgress(db, weak[0].id);
  const after = gradeCard(db, weak[0].id, 'good', NOW);
  expect(after.stability).toBeGreaterThanOrEqual(before.stability);
  expect(after.due.getTime()).toBeGreaterThan(NOW.getTime());
  expect(getTopUpCardIds(db, 'ja', new Date(NOW.getTime() + 60_000))).toEqual([weak[1].id]);
  gradeCard(db, weak[1].id, 'good', new Date(NOW.getTime() + 120_000));
  expect(getTopUpCardIds(db, 'ja', new Date(NOW.getTime() + 180_000))).toEqual([]);
  // The next day, the next share.
  expect(getTopUpCardIds(db, 'ja', new Date(NOW.getTime() + DAY))).toHaveLength(2);
});

test('the daily minutes are respected', () => {
  Array.from({ length: 30 }, (_, i) => weakCard(`語${i}`, null, 2 + i / 10));
  // 30 weak over 3 days = 10 today; 1 minute at the default 8 s an answer fits 7.
  saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline, minutesPerDay: 1 }, SET);
  expect(getTopUpCardIds(db, 'ja', NOW)).toHaveLength(7);
  saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline, minutesPerDay: 60 }, SET);
  expect(getTopUpCardIds(db, 'ja', NOW)).toHaveLength(10);
});

test('working out the top-up changes no card and no progress', () => {
  const card = weakCard('改札', null);
  saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline }, SET);
  const before = getProgress(db, card.id);
  getDueCards(db, { kind: 'library' }, 'ja', NOW);
  expect(getProgress(db, card.id)).toEqual(before);
});

test('time already spent today and reviews still due today come out of the minutes first', () => {
  const station = createFolder(db, '駅', SET);
  Array.from({ length: 30 }, (_, i) => weakCard(`語${i}`, station.id, 2 + i / 10));
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station.id }], deadline, minutesPerDay: 1 },
    SET,
  );
  expect(getTopUpCardIds(db, 'ja', NOW)).toHaveLength(7); // 60 s / 8 s = 7.5 answers

  // Two learned Inbox cards due today: 2 × (1 + 0.1 × 2) = 2.4 answers still to do.
  const due = [createCard(db, { term: '天気' }, SET), createCard(db, { term: '雨' }, SET)];
  for (const c of due) {
    gradeCard(db, c.id, 'good', SET);
    sqlite
      .prepare(
        'UPDATE review_states SET state = 2, stability = 30, last_review = ?, due = ? WHERE card_id = ?',
      )
      .run(NOW.getTime() - 30 * DAY, NOW.getTime() - 3_600_000, c.id);
  }
  expect(getTopUpCardIds(db, 'ja', NOW)).toHaveLength(5); // floor(7.5 − 2.4)

  // After answering them (2 answers given, nothing due): floor(7.5 − 2) = 5.
  const later = new Date(NOW.getTime() + 60_000);
  for (const c of due) gradeCard(db, c.id, 'good', later);
  expect(getTopUpCardIds(db, 'ja', new Date(later.getTime() + 60_000))).toHaveLength(5);
});

test('an overdue catch-up also comes out of the minutes before any top-up', () => {
  const station = createFolder(db, '駅', SET);
  Array.from({ length: 30 }, (_, i) => weakCard(`語${i}`, station.id, 2 + i / 10));
  saveGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station.id }], deadline, minutesPerDay: 1 },
    SET,
  );
  // Two learned Inbox cards overdue since 3 days ago: 2 × 1.2 = 2.4 answers to catch up.
  for (const term of ['天気', '雨']) {
    const c = createCard(db, { term }, SET);
    gradeCard(db, c.id, 'good', SET);
    sqlite
      .prepare(
        'UPDATE review_states SET state = 2, stability = 30, last_review = ?, due = ? WHERE card_id = ?',
      )
      .run(NOW.getTime() - 30 * DAY, NOW.getTime() - 3 * DAY, c.id);
  }
  expect(getTopUpCardIds(db, 'ja', NOW)).toHaveLength(5); // floor(7.5 − 2.4)
});
