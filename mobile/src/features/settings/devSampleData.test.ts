// Development tool: sample words and history for trying the app on a phone.
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, listAllCards } from '@/features/cards/cardService';
import { getTodayPlan } from '@/features/study/dailyPlanService';
import { getTodayStats } from '@/features/study/statsService';

import { loadSampleData } from './devSampleData';

let db: Db;
const NOW = new Date(2026, 11, 4, 9);

beforeEach(async () => {
  ({ db } = await createTestDrizzle());
});

test('fills the Japanese library with words in folders and the Inbox', () => {
  const added = loadSampleData(db, 'ja', NOW);
  expect(added).toBeGreaterThanOrEqual(30);
  const cards = listAllCards(db, 'ja');
  expect(cards).toHaveLength(added);
  expect(cards.some((c) => c.folderId === null)).toBe(true);
  expect(cards.some((c) => c.folderId !== null)).toBe(true);
  expect(listAllCards(db, 'en')).toEqual([]);
});

test('gives a mix of new, learned and due cards, and a streak alive today', () => {
  loadSampleData(db, 'ja', NOW);
  const stats = getTodayStats(db, 'ja', NOW);
  expect(stats.streak).toBe(5);
  expect(stats.studiedToday).toBe(false);
  const plan = getTodayPlan(db, 'ja', NOW);
  expect(plan.newLeft).toBeGreaterThan(0);
  expect(plan.reviewsLeft).toBeGreaterThan(0);
  expect(stats.learned).toBeGreaterThan(0);
  expect(stats.learned).toBeLessThan(stats.total);
});

test('running it twice adds nothing new and keeps the first history', () => {
  loadSampleData(db, 'ja', NOW);
  const before = getTodayStats(db, 'ja', NOW);
  expect(loadSampleData(db, 'ja', NOW)).toBe(0);
  expect(getTodayStats(db, 'ja', NOW)).toEqual(before);
});

test('words the learner already has are skipped, and their cards are left alone', () => {
  const mine = createCard(db, { term: '改札', meaning: 'my own meaning' }, NOW);
  loadSampleData(db, 'ja', NOW);
  const kaisatsu = listAllCards(db, 'ja').filter((c) => c.term === '改札');
  expect(kaisatsu).toEqual([expect.objectContaining({ id: mine.id, meaning: 'my own meaning' })]);
});

test('the English library gets English words with Japanese meanings', () => {
  expect(loadSampleData(db, 'en', NOW)).toBeGreaterThanOrEqual(20);
  expect(listAllCards(db, 'en').find((c) => c.term === 'deadline')?.meaning).toBe('締め切り');
  expect(listAllCards(db, 'ja')).toEqual([]);
});
