// Task 5.1: search over the learner's library. Real SQLite database, real migrations.
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, deleteCard, moveCard, updateCard } from '@/features/cards/cardService';
import { createFolder, deleteFolder } from '@/features/library/folderService';

import { searchCards } from './searchService';

let db: Db;
const T0 = new Date(2026, 11, 1, 8);
const T1 = new Date(2026, 11, 2, 8);

beforeEach(async () => {
  ({ db } = await createTestDrizzle());
});

const found = (query: string, language: 'ja' | 'en' = 'ja') =>
  searchCards(db, language, query).map((r) => [r.card.term, r.folderName]);

test('finds cards anywhere in the library, with the name of their folder or the Inbox', () => {
  const station = createFolder(db, '駅', T0);
  createCard(db, { term: '改札', reading: 'かいさつ', folderId: station.id }, T0);
  createCard(db, { term: '改札口', reading: 'かいさつぐち' }, T1);
  expect(found('かいさつ')).toEqual([
    ['改札', '駅'],
    ['改札口', null],
  ]);
});

test('only the language being learned is searched', () => {
  createCard(db, { term: '駅', meaning: 'station' }, T0);
  createCard(db, { term: 'station', meaning: '駅', language: 'en' }, T0);
  expect(found('station', 'ja')).toEqual([['駅', null]]);
  expect(found('station', 'en')).toEqual([['station', null]]);
});

test('deleted cards are never found', () => {
  const card = createCard(db, { term: '改札' }, T0);
  deleteCard(db, card.id, T1);
  expect(found('改札')).toEqual([]);
});

test('an edited card is found by its new text, not the old one', () => {
  const card = createCard(db, { term: '改札', meaning: 'gate' }, T0);
  updateCard(db, card.id, { meaning: 'ticket barrier' }, T1);
  expect(found('barrier')).toEqual([['改札', null]]);
  expect(found('gate')).toEqual([]);
});

test('a moved card shows its new folder; a deleted folder’s cards show as Inbox', () => {
  const station = createFolder(db, '駅', T0);
  const food = createFolder(db, '食べ物', T0);
  const card = createCard(db, { term: '改札', folderId: station.id }, T0);
  moveCard(db, card.id, food.id, T1);
  expect(found('改札')).toEqual([['改札', '食べ物']]);
  deleteFolder(db, food.id, T1);
  expect(found('改札')).toEqual([['改札', null]]);
});

test('a blank search returns nothing', () => {
  createCard(db, { term: '改札' }, T0);
  expect(found('   ')).toEqual([]);
});
