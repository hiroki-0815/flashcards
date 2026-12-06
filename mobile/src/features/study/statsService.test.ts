// Task 4.7: Today's numbers. Real SQLite database, real migrations; local times.
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, deleteCard } from '@/features/cards/cardService';

import { getProgress, gradeCard } from './reviewService';
import { getTodayStats } from './statsService';

let db: Db;
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
const NOW = at(4, 9);

beforeEach(async () => {
  ({ db } = await createTestDrizzle());
});

const add = (term: string, language: 'ja' | 'en' = 'ja') =>
  createCard(db, { term, language }, at(1, 8));

/** Answers Good each time the card is due until it reaches the Review stage. */
/** Answers "good" whenever due until stability reaches 21 days; returns when that happened. */
function establish(cardId: string, start: Date): Date {
  let now = start;
  while (getProgress(db, cardId, now).stability < 21 || getProgress(db, cardId, now).state !== 2) {
    gradeCard(db, cardId, 'good', now);
    now = new Date(Math.max(getProgress(db, cardId, now).due.getTime(), now.getTime() + 1000));
  }
  return now;
}

function learn(cardId: string, start: Date) {
  let now = start;
  while (getProgress(db, cardId, now).state !== 2) {
    gradeCard(db, cardId, 'good', now);
    now = getProgress(db, cardId, now).due;
  }
}

test('an empty library: nothing waiting, no streak, nothing learned', () => {
  expect(getTodayStats(db, 'ja', NOW)).toEqual({
    streak: 0,
    studiedToday: false,
    cardsStudiedToday: 0,
    established: 0,
    total: 0,
  });
});

// What is left today (reviews and new words) is today's list: dailyPlanService.test.ts.

test('studied today counts different cards, practice and repeats included once', () => {
  const a = add('改札');
  const b = add('駅');
  gradeCard(db, a.id, 'again', at(4, 7));
  gradeCard(db, a.id, 'good', at(4, 7, 5));
  gradeCard(db, b.id, 'easy', at(4, 8));
  gradeCard(db, b.id, 'good', at(3, 20)); // yesterday: not today
  expect(getTodayStats(db, 'ja', NOW)).toMatchObject({ cardsStudiedToday: 2, studiedToday: true });
});

test('the streak comes from the answer history', () => {
  const a = add('改札');
  gradeCard(db, a.id, 'good', at(2, 20));
  gradeCard(db, a.id, 'good', at(3, 20));
  expect(getTodayStats(db, 'ja', NOW)).toMatchObject({ streak: 2, studiedToday: false });
  gradeCard(db, a.id, 'good', at(4, 8));
  expect(getTodayStats(db, 'ja', NOW)).toMatchObject({ streak: 3, studiedToday: true });
});

test('answers for a card deleted later still count toward the streak', () => {
  const a = add('改札');
  gradeCard(db, a.id, 'good', at(3, 20));
  deleteCard(db, a.id, at(3, 21));
  expect(getTodayStats(db, 'ja', NOW).streak).toBe(1);
});

test('memory established: reaching long-term review alone is not enough (stability under 21 days)', () => {
  const a = add('改札');
  add('駅');
  learn(a.id, at(1, 9));
  const reviewAt = getProgress(db, a.id).due;
  expect(getProgress(db, a.id, reviewAt).stability).toBeLessThan(21);
  expect(getTodayStats(db, 'ja', reviewAt)).toMatchObject({ established: 0, total: 2 });
});

test('memory established after reviews on time; a forgotten card drops out', () => {
  const a = add('改札');
  add('駅');
  const at21 = establish(a.id, at(-200, 9));
  expect(getTodayStats(db, 'ja', at21)).toMatchObject({ established: 1, total: 2 });
  gradeCard(db, a.id, 'again', at21);
  expect(getTodayStats(db, 'ja', at21)).toMatchObject({ established: 0, total: 2 });
});

test('deleted cards are not in established or the total', () => {
  const a = add('改札');
  const done = establish(a.id, at(-200, 9));
  deleteCard(db, a.id, done);
  expect(getTodayStats(db, 'ja', done)).toMatchObject({ established: 0, total: 0 });
});

test('each learning language has its own numbers', () => {
  const ja = add('改札');
  add('station', 'en');
  gradeCard(db, ja.id, 'good', at(4, 8));
  expect(getTodayStats(db, 'en', NOW)).toMatchObject({
    streak: 0,
    cardsStudiedToday: 0,
    total: 1,
  });
  expect(getTodayStats(db, 'ja', NOW)).toMatchObject({ streak: 1, cardsStudiedToday: 1, total: 1 });
});
