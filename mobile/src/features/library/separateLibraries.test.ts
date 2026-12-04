// Task 2B.4: each learning language has its own library (cards, folders, Inbox).
// Switching shows the other one; nothing is ever mixed, moved across or lost.
import type { DatabaseSync } from 'node:sqlite';

import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, getCard, listCards, moveCard } from '@/features/cards/cardService';
import { isAppError, type AppErrorCode } from '@/lib/errors';

import { countInboxCards } from './folderRepository';
import { createFolder, deleteFolder, getFolderTree, renameFolder } from './folderService';

let db: Db;
let sqlite: DatabaseSync;
const T0 = new Date(Date.UTC(2026, 11, 3, 8));
const T1 = new Date(Date.UTC(2026, 11, 3, 9));

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
});

function expectAppError(fn: () => unknown, code: AppErrorCode) {
  let thrown: unknown;
  try {
    fn();
  } catch (e) {
    thrown = e;
  }
  expect(isAppError(thrown, code)).toBe(true);
}

const terms = (cards: { term: string }[]) => cards.map((c) => c.term).sort();
const folderNames = (language: 'ja' | 'en') => getFolderTree(db, language).map((f) => f.name);
const countRows = (table: string) =>
  (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

test('a new card is Japanese unless a language is given', () => {
  expect(createCard(db, { term: '改札' }, T0).language).toBe('ja');
  expect(createCard(db, { term: 'ticket gate', language: 'en' }, T0).language).toBe('en');
});

test('each language has its own Inbox: lists and counts never mix', () => {
  createCard(db, { term: '改札' }, T0);
  createCard(db, { term: '駅' }, T0);
  createCard(db, { term: 'ticket gate', language: 'en' }, T0);

  expect(terms(listCards(db, null, 'ja'))).toEqual(['改札', '駅']);
  expect(terms(listCards(db, null, 'en'))).toEqual(['ticket gate']);
  expect(countInboxCards(db, 'ja')).toBe(2);
  expect(countInboxCards(db, 'en')).toBe(1);
});

test('each language has its own folders, with their own card counts', () => {
  const station = createFolder(db, '駅', T0, 'ja');
  const travel = createFolder(db, 'Travel', T0, 'en');
  createCard(db, { term: '改札', folderId: station.id }, T0);
  createCard(db, { term: 'platform', language: 'en', folderId: travel.id }, T0);
  createCard(db, { term: 'ticket', language: 'en', folderId: travel.id }, T0);

  expect(getFolderTree(db, 'ja')).toEqual([
    expect.objectContaining({ id: station.id, name: '駅', cardCount: 1 }),
  ]);
  expect(getFolderTree(db, 'en')).toEqual([
    expect.objectContaining({ id: travel.id, name: 'Travel', cardCount: 2 }),
  ]);
});

test('the same folder name can exist once in each library', () => {
  createFolder(db, 'Food', T0, 'ja');
  expect(createFolder(db, 'food', T0, 'en').name).toBe('food');
  expectAppError(() => createFolder(db, 'FOOD', T0, 'en'), 'folder/name-taken');
  expect(folderNames('ja')).toEqual(['Food']);
  expect(folderNames('en')).toEqual(['food']);
});

test('renaming checks names only within the folder’s own library', () => {
  createFolder(db, 'Food', T0, 'ja');
  const en = createFolder(db, 'Meals', T0, 'en');
  expect(renameFolder(db, en.id, 'Food', T1).name).toBe('Food');
  createFolder(db, 'Drinks', T0, 'en');
  expectAppError(() => renameFolder(db, en.id, 'drinks', T1), 'folder/name-taken');
});

test('a card cannot be saved into a folder of the other language; nothing is saved', () => {
  const enFolder = createFolder(db, 'Travel', T0, 'en');
  const before = [countRows('cards'), countRows('review_states')];
  expectAppError(
    () => createCard(db, { term: '改札', folderId: enFolder.id }, T0),
    'folder/not-found',
  );
  expect([countRows('cards'), countRows('review_states')]).toEqual(before);
});

test('a card cannot be moved into a folder of the other language; it stays put', () => {
  const enFolder = createFolder(db, 'Travel', T0, 'en');
  const card = createCard(db, { term: '改札' }, T0);
  expectAppError(() => moveCard(db, card.id, enFolder.id, T1), 'folder/not-found');
  expect(getCard(db, card.id)).toMatchObject({ folderId: null, language: 'ja', updatedAt: T0 });
});

test('moving within a library still works, and to the Inbox it lands in its own Inbox', () => {
  const a = createFolder(db, 'A', T0, 'en');
  const b = createFolder(db, 'B', T0, 'en');
  const card = createCard(db, { term: 'gate', language: 'en', folderId: a.id }, T0);
  moveCard(db, card.id, b.id, T1);
  moveCard(db, card.id, null, T1);
  expect(terms(listCards(db, null, 'en'))).toEqual(['gate']);
  expect(listCards(db, null, 'ja')).toEqual([]);
});

test('deleting an English folder sends its cards to the English Inbox, progress kept', () => {
  const travel = createFolder(db, 'Travel', T0, 'en');
  const card = createCard(db, { term: 'platform', language: 'en', folderId: travel.id }, T0);
  sqlite.prepare('UPDATE review_states SET reps = 6 WHERE card_id = ?').run(card.id);
  deleteFolder(db, travel.id, T1);

  expect(terms(listCards(db, null, 'en'))).toEqual(['platform']);
  expect(listCards(db, null, 'ja')).toEqual([]);
  expect(sqlite.prepare('SELECT reps FROM review_states WHERE card_id = ?').get(card.id)).toEqual({
    reps: 6,
  });
});
