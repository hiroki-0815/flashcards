// Task 5.1: search over the learner's library. Real SQLite database, real migrations.
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, deleteCard, moveCard, updateCard } from '@/features/cards/cardService';
import { createFolder, deleteFolder } from '@/features/library/folderService';

import { getProgress, gradeCard } from '@/features/study/reviewService';

import { browseLibrary, searchCards } from './searchService';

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

describe('browsing by status, folder and order (5.2)', () => {
  const options = (o: Partial<Parameters<typeof browseLibrary>[2]>) => ({
    query: '',
    status: 'all' as const,
    folder: 'all' as const,
    sort: null,
    ...o,
  });
  const listed = (o: Partial<Parameters<typeof browseLibrary>[2]>, now = T1) =>
    browseLibrary(db, 'ja', options(o), now).map((r) => r.card.term);

  test('status comes from the real learning progress', () => {
    const a = createCard(db, { term: '改札' }, T0);
    createCard(db, { term: '駅' }, T0);
    gradeCard(db, a.id, 'again', T1); // studied, back in minutes: learning
    expect(listed({ status: 'new' })).toEqual(['駅']);
    expect(listed({ status: 'learning' })).toEqual(['改札']);
    expect(listed({ status: 'established' })).toEqual([]);
  });

  test('memory established once the criteria hold: long-term, stability 21 days or more, recalled now', () => {
    const a = createCard(db, { term: '改札' }, T0);
    let now = T0;
    while (getProgress(db, a.id, now).state !== 2 || getProgress(db, a.id, now).stability < 21) {
      gradeCard(db, a.id, 'good', now);
      now = new Date(Math.max(now.getTime() + 60_000, getProgress(db, a.id).due.getTime()));
    }
    expect(listed({ status: 'established' }, now)).toEqual(['改札']);
    expect(listed({ status: 'learning' }, now)).toEqual([]);
    // Long overdue: its recall falls below 85%, so it is learning again until reviewed.
    const late = new Date(now.getTime() + 300 * 24 * 60 * 60 * 1000);
    expect(listed({ status: 'established' }, late)).toEqual([]);
    expect(listed({ status: 'learning' }, late)).toEqual(['改札']);
  });

  test('a folder lists only its own cards, and works with a query', () => {
    const station = createFolder(db, '駅', T0);
    createCard(db, { term: '改札', folderId: station.id }, T0);
    createCard(db, { term: '改札口' }, T0);
    expect(listed({ folder: station.id })).toEqual(['改札']);
    expect(listed({ folder: null, query: '改札' })).toEqual(['改札口']);
  });

  test('a folder lists the cards in its subfolders too, but not the other way round', () => {
    const station = createFolder(db, '駅', T0);
    const transfer = createFolder(db, '乗り換え', T0, 'ja', station.id);
    createCard(db, { term: '駅前', folderId: station.id }, T0);
    createCard(db, { term: '乗車', folderId: transfer.id }, T0);
    createCard(db, { term: '傘' }, T0);
    expect(listed({ folder: station.id }).sort()).toEqual(['乗車', '駅前']);
    expect(listed({ folder: transfer.id })).toEqual(['乗車']);
    expect(listed({ folder: null })).toEqual(['傘']);
  });

  test('most forgotten first uses how often each card was forgotten', () => {
    const a = createCard(db, { term: '改札' }, T0);
    createCard(db, { term: '駅' }, T1);
    let now = T0;
    for (let i = 0; i < 4; i++) {
      gradeCard(db, a.id, 'good', now);
      now = new Date(Math.max(now.getTime(), getProgress(db, a.id).due.getTime()));
    }
    gradeCard(db, a.id, 'again', now); // forgotten once after being learned
    expect(getProgress(db, a.id).lapses).toBe(1);
    expect(listed({ folder: null, sort: 'forgotten' }, now)).toEqual(['改札', '駅']);
    expect(listed({ folder: null, sort: 'newest' }, now)).toEqual(['駅', '改札']);
  });

  test('deleted cards never appear in any list', () => {
    const card = createCard(db, { term: '改札' }, T0);
    deleteCard(db, card.id, T1);
    expect(listed({ status: 'new' })).toEqual([]);
    expect(listed({ folder: null })).toEqual([]);
  });
});
