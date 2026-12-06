// Task 4.4: which cards a session studies today. Real SQLite database, real migrations.
import type { DatabaseSync } from 'node:sqlite';

import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, deleteCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';

import { NEW_WORDS_PER_DAY as NEW_CARDS_PER_DAY } from './dailyPlan';
import { gradeCard, getProgress } from './reviewService';
import { countDueCards, getDueCards, getStudyCards, type StudyScope } from './studyQueueService';

let db: Db;
let sqlite: DatabaseSync;
const LIBRARY: StudyScope = { kind: 'library' };
const INBOX: StudyScope = { kind: 'folder', folderId: null };

// Local times: 9:00 on 4 Dec 2026.
const NOW = new Date(2026, 11, 4, 9);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
});

const terms = (cards: { term: string }[]) => cards.map((c) => c.term);

/** Studies a card until it is learned (Review state), answering each time it is due. */
function learn(cardId: string, start: Date) {
  let now = start;
  for (let i = 0; i < 3; i++) {
    gradeCard(db, cardId, 'good', now);
    now = getProgress(db, cardId).due;
  }
  return getProgress(db, cardId);
}

test('new cards are due at once, oldest added first', () => {
  createCard(db, { term: '駅' }, at(2, 8));
  createCard(db, { term: '改札' }, at(1, 8));
  expect(terms(getDueCards(db, LIBRARY, 'ja', NOW))).toEqual(['改札', '駅']);
});

test('a learned card waits until its due day, then comes back', () => {
  const card = createCard(db, { term: '改札' }, at(1, 8));
  const { due } = learn(card.id, at(1, 8));
  expect(due.getTime()).toBeGreaterThan(at(2, 0).getTime());
  const dayBefore = new Date(due.getTime() - 24 * 60 * 60 * 1000);
  dayBefore.setHours(0, 0, 0, 0);
  expect(getDueCards(db, LIBRARY, 'ja', dayBefore)).toEqual([]);
  expect(terms(getDueCards(db, LIBRARY, 'ja', due))).toEqual(['改札']);
});

test('due reviews come before new cards', () => {
  const old = createCard(db, { term: '改札' }, at(1, 8));
  const { due } = learn(old.id, at(1, 8));
  createCard(db, { term: '駅' }, at(1, 9));
  expect(terms(getDueCards(db, LIBRARY, 'ja', due))).toEqual(['改札', '駅']);
});

test(`at most ${NEW_CARDS_PER_DAY} new cards a day, counting ones already started today`, () => {
  const cards = Array.from({ length: 25 }, (_, i) =>
    createCard(db, { term: `w${String(i).padStart(2, '0')}` }, at(1, 8, i)),
  );
  expect(getDueCards(db, LIBRARY, 'ja', NOW)).toHaveLength(NEW_CARDS_PER_DAY);

  for (const card of cards.slice(0, 5)) gradeCard(db, card.id, 'easy', at(4, 8));
  // 5 started today: 15 more new cards today (the 5 are no longer new and not due today).
  expect(getDueCards(db, LIBRARY, 'ja', NOW)).toHaveLength(NEW_CARDS_PER_DAY - 5);
});

test('new cards started yesterday do not use up today’s allowance', () => {
  const cards = Array.from({ length: 25 }, (_, i) =>
    createCard(db, { term: `w${i}` }, at(1, 8, i)),
  );
  for (const card of cards.slice(0, 20)) gradeCard(db, card.id, 'easy', at(3, 23, 59));
  expect(getDueCards(db, LIBRARY, 'ja', NOW)).toHaveLength(5);
});

test('a card answered "Again" today is due again today', () => {
  const card = createCard(db, { term: '改札' }, at(1, 8));
  gradeCard(db, card.id, 'again', at(4, 8));
  expect(terms(getDueCards(db, LIBRARY, 'ja', NOW))).toEqual(['改札']);
});

test('a folder session only has that folder’s cards; the Inbox only cards without a folder', () => {
  const station = createFolder(db, '駅', at(1, 8));
  createCard(db, { term: '改札', folderId: station.id }, at(1, 8));
  createCard(db, { term: 'お茶' }, at(1, 8));
  expect(terms(getDueCards(db, { kind: 'folder', folderId: station.id }, 'ja', NOW))).toEqual([
    '改札',
  ]);
  expect(terms(getDueCards(db, INBOX, 'ja', NOW))).toEqual(['お茶']);
  expect(countDueCards(db, LIBRARY, 'ja', NOW)).toBe(2);
});

test('deleted cards and cards of the other learning language are never studied', () => {
  const gone = createCard(db, { term: '改札' }, at(1, 8));
  deleteCard(db, gone.id, at(1, 9));
  createCard(db, { term: 'station', language: 'en' }, at(1, 8));
  createCard(db, { term: '駅' }, at(1, 8));
  expect(terms(getDueCards(db, LIBRARY, 'ja', NOW))).toEqual(['駅']);
  expect(terms(getDueCards(db, LIBRARY, 'en', NOW))).toEqual(['station']);
});

test('new cards studied in English do not use up the Japanese allowance', () => {
  const en = Array.from({ length: 20 }, (_, i) =>
    createCard(db, { term: `e${i}`, language: 'en' }, at(1, 8)),
  );
  for (const card of en) gradeCard(db, card.id, 'easy', at(4, 8));
  createCard(db, { term: '駅' }, at(1, 8));
  expect(terms(getDueCards(db, LIBRARY, 'ja', NOW))).toEqual(['駅']);
});

test('a card without a progress row (should not happen) is studied as a new card', () => {
  const card = createCard(db, { term: '改札' }, at(1, 8));
  sqlite.prepare('DELETE FROM review_states WHERE card_id = ?').run(card.id);
  expect(terms(getDueCards(db, LIBRARY, 'ja', NOW))).toEqual(['改札']);
});

test('a session goes through every card: today’s first, then cards not due yet, then more new cards', () => {
  const learned = createCard(db, { term: '改札' }, at(1, 8));
  gradeCard(db, learned.id, 'easy', at(3, 8)); // yesterday: not due for days
  const fresh = Array.from({ length: NEW_CARDS_PER_DAY + 2 }, (_, i) =>
    createCard(db, { term: `w${String(i).padStart(2, '0')}` }, at(2, 8, i)),
  );
  const order = terms(getStudyCards(db, LIBRARY, 'ja', NOW));
  expect(order).toHaveLength(fresh.length + 1); // nothing left out
  expect(order.slice(0, NEW_CARDS_PER_DAY)).toEqual(
    fresh.slice(0, NEW_CARDS_PER_DAY).map((c) => c.term),
  );
  expect(order[NEW_CARDS_PER_DAY]).toBe('改札'); // "Easy" card: still there, after today's
  expect(order.slice(NEW_CARDS_PER_DAY + 1)).toEqual(
    fresh.slice(NEW_CARDS_PER_DAY).map((c) => c.term),
  ); // the 2 beyond today's allowance
});

test('a folder session goes through all of that folder’s cards, due or not', () => {
  const station = createFolder(db, '駅', at(1, 8));
  const a = createCard(db, { term: '改札', folderId: station.id }, at(1, 8));
  gradeCard(db, a.id, 'easy', at(4, 8));
  createCard(db, { term: 'お茶' }, at(1, 8));
  expect(terms(getStudyCards(db, { kind: 'folder', folderId: station.id }, 'ja', NOW))).toEqual([
    '改札',
  ]);
});
