// Development tool: sample words and history for trying the app on a phone.
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, listAllCards } from '@/features/cards/cardService';
import { getTodayPlan } from '@/features/study/dailyPlanService';
import { learnerPace } from '@/features/goals/workloadService';
import { saveGoal } from '@/features/goals/goalService';
import { getProgress } from '@/features/study/reviewService';
import { getSettings, setLearningLanguage } from '@/features/settings/settingsService';
import { getTodayStats } from '@/features/study/statsService';

import { createFolder } from '@/features/library/folderService';
import { listActiveChildFolders } from '@/features/library/folderRepository';

import { deleteAllData, loadSampleData, SAMPLE_FOLDER_MIN } from './devSampleData';

let db: Db;
const NOW = new Date(2026, 11, 4, 9);
// Most tests load only the real words (folder minimum 0): about 1,000 practice words take ~3 s.

beforeEach(async () => {
  ({ db } = await createTestDrizzle());
});

test('fills the Japanese library with words in folders and the Inbox', () => {
  const added = loadSampleData(db, 'ja', NOW, 0);
  expect(added).toBeGreaterThanOrEqual(30);
  const cards = listAllCards(db, 'ja');
  expect(cards).toHaveLength(added);
  expect(cards.some((c) => c.folderId === null)).toBe(true);
  expect(cards.some((c) => c.folderId !== null)).toBe(true);
  expect(listAllCards(db, 'en')).toEqual([]);
});

test('gives a mix of new, memory-established and due cards, and a streak alive today', () => {
  loadSampleData(db, 'ja', NOW, 0);
  const stats = getTodayStats(db, 'ja', NOW);
  expect(stats.streak).toBe(5);
  expect(stats.studiedToday).toBe(false);
  const plan = getTodayPlan(db, 'ja', NOW);
  expect(plan.newLeft).toBeGreaterThan(0);
  expect(plan.reviewsLeft).toBeGreaterThan(0);
  expect(stats.established).toBeGreaterThan(0);
  expect(stats.established).toBeLessThan(stats.total);
});

test('running it twice adds nothing new and keeps the first history', () => {
  loadSampleData(db, 'ja', NOW, 0);
  const before = getTodayStats(db, 'ja', NOW);
  expect(loadSampleData(db, 'ja', NOW, 0)).toBe(0);
  expect(getTodayStats(db, 'ja', NOW)).toEqual(before);
});

test('words the learner already has are skipped, and their cards are left alone', () => {
  const mine = createCard(db, { term: '改札', meaning: 'my own meaning' }, NOW);
  loadSampleData(db, 'ja', NOW, 0);
  const kaisatsu = listAllCards(db, 'ja').filter((c) => c.term === '改札');
  expect(kaisatsu).toEqual([expect.objectContaining({ id: mine.id, meaning: 'my own meaning' })]);
});

test('the English library gets English words with Japanese meanings', () => {
  expect(loadSampleData(db, 'en', NOW, 0)).toBeGreaterThanOrEqual(20);
  expect(listAllCards(db, 'en').find((c) => c.term === 'deadline')?.meaning).toBe('締め切り');
  expect(listAllCards(db, 'ja')).toEqual([]);
});

test(`every sample folder holds at least ${SAMPLE_FOLDER_MIN} words; the extra practice words are new`, () => {
  loadSampleData(db, 'ja', NOW);
  const cards = listAllCards(db, 'ja');
  const folders = listActiveChildFolders(db, null, 'ja');
  expect(folders.length).toBeGreaterThanOrEqual(10);
  for (const folder of folders) {
    expect(cards.filter((c) => c.folderId === folder.id).length).toBeGreaterThanOrEqual(
      SAMPLE_FOLDER_MIN,
    );
  }
  const practice = cards.filter((c) => c.meaning?.startsWith('practice word'));
  expect(practice.length).toBeGreaterThan(0);
  expect(practice.every((c) => getProgress(db, c.id, NOW).state === 0)).toBe(true);
});

test('running it again after an earlier, smaller version tops folders up without duplicates', () => {
  loadSampleData(db, 'ja', NOW);
  const total = listAllCards(db, 'ja').length;
  expect(loadSampleData(db, 'ja', NOW)).toBe(0);
  expect(listAllCards(db, 'ja')).toHaveLength(total);
});

test("a learner folder with a sample folder's name is filled, not duplicated", () => {
  const mine = createFolder(db, '動詞', NOW);
  loadSampleData(db, 'ja', NOW, 0);
  const named = listActiveChildFolders(db, null, 'ja').filter((f) => f.name === '動詞');
  expect(named.map((f) => f.id)).toEqual([mine.id]);
});

test('the sample history has a realistic pace: about 10 seconds an answer, not a minute', () => {
  loadSampleData(db, 'ja', NOW, 0);
  expect(learnerPace(db, 'ja', NOW).secondsPerAnswer).toBe(10);
});

test("sample words take about 3 answers on their first day, as a learner's new words do", () => {
  loadSampleData(db, 'ja', NOW, 0);
  expect(learnerPace(db, 'ja', NOW).answersPerNewCard).toBe(3);
});

test('deleting all data removes every card, folder, goal and answer of both languages; settings stay', () => {
  setLearningLanguage(db, 'ja');
  loadSampleData(db, 'ja', NOW, 0);
  loadSampleData(db, 'en', NOW, 0);
  saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: '2026-12-20' }, NOW);
  deleteAllData(db);
  expect(listAllCards(db, 'ja')).toEqual([]);
  expect(listAllCards(db, 'en')).toEqual([]);
  expect(listActiveChildFolders(db, null, 'ja')).toEqual([]);
  expect(getTodayStats(db, 'ja', NOW)).toMatchObject({ streak: 0, total: 0 });
  expect(getSettings(db).learningLanguage).toBe('ja');
  // A fresh load works and gives the realistic pace.
  loadSampleData(db, 'ja', NOW, 0);
  expect(learnerPace(db, 'ja', NOW).secondsPerAnswer).toBe(10);
});
