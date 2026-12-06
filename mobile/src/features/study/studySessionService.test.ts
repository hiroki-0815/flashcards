// Task 4.5: resuming a session after an interruption. Real SQLite database.
import type { DatabaseSync } from 'node:sqlite';

import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, deleteCard } from '@/features/cards/cardService';

import {
  endSession,
  lastSessionEnd,
  findResumableSession,
  loadSession,
  saveSessionProgress,
  saveSessionTime,
  type SessionProgress,
} from './studySessionService';

let db: Db;
let sqlite: DatabaseSync;
// Local times on 4 Dec 2026.
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
});

function threeCards() {
  return ['改札', '駅', 'ホーム'].map((term) => createCard(db, { term }, at(1, 8)).id);
}

const session = (cardIds: string[], overrides: Partial<SessionProgress> = {}): SessionProgress => ({
  id: 's1',
  language: 'ja',
  scope: { kind: 'library' },
  mode: 'due',
  purpose: 'study',
  planId: null,
  timeLimitSec: 300,
  startedAt: at(4, 8),
  cardIds,
  position: 1,
  elapsedMs: 40_000,
  ...overrides,
});

test('an interrupted session resumes at the next card with its time and settings', () => {
  const ids = threeCards();
  saveSessionProgress(db, session(ids), false, at(4, 8, 1));
  expect(findResumableSession(db, 'ja', at(4, 9))).toEqual({
    id: 's1',
    cardsLeft: 2,
    kind: 'today',
  });
  const loaded = loadSession(db, 's1');
  expect(loaded?.cards.map((c) => c.term)).toEqual(['改札', '駅', 'ホーム']);
  expect(loaded?.session).toMatchObject({
    position: 1,
    elapsedMs: 40_000,
    timeLimitSec: 300,
    mode: 'due',
    scope: { kind: 'library' },
    startedAt: at(4, 8),
  });
});

test('a folder or Inbox session resumes with the same scope', () => {
  const ids = threeCards();
  saveSessionProgress(
    db,
    session(ids, { scope: { kind: 'folder', folderId: null }, mode: 'all' }),
    false,
    at(4, 8),
  );
  expect(loadSession(db, 's1')?.session).toMatchObject({
    scope: { kind: 'folder', folderId: null },
    mode: 'all',
  });
  saveSessionProgress(
    db,
    session(ids, { id: 's2', scope: { kind: 'folder', folderId: 'f1' } }),
    false,
    at(4, 8),
  );
  expect(loadSession(db, 's2')?.session.scope).toEqual({ kind: 'folder', folderId: 'f1' });
});

test("the offer says what was interrupted: today's list, extra practice, a folder or a final check", () => {
  const ids = threeCards();
  const kindAfter = (overrides: Partial<SessionProgress>) => {
    saveSessionProgress(db, session(ids, overrides), false, at(4, 8, 1));
    return findResumableSession(db, 'ja', at(4, 9))?.kind;
  };
  expect(kindAfter({ id: 'a' })).toBe('today');
  expect(kindAfter({ id: 'b', mode: 'all' })).toBe('extra');
  expect(kindAfter({ id: 'c', scope: { kind: 'folder', folderId: null } })).toBe('folder');
  expect(kindAfter({ id: 'd', scope: { kind: 'folder', folderId: 'f1' } })).toBe('folder');
  expect(kindAfter({ id: 'e', purpose: 'final-check', planId: 'p1', mode: 'all' })).toBe(
    'final-check',
  );
});

test('progress saved again replaces the earlier position (one row per session)', () => {
  const ids = threeCards();
  saveSessionProgress(db, session(ids), false, at(4, 8, 1));
  saveSessionProgress(db, session(ids, { position: 2, elapsedMs: 90_000 }), false, at(4, 8, 2));
  expect(loadSession(db, 's1')?.session).toMatchObject({ position: 2, elapsedMs: 90_000 });
  expect(sqlite.prepare('SELECT count(*) AS n FROM study_sessions').get()).toEqual({ n: 1 });
});

test('a finished session is not offered again', () => {
  const ids = threeCards();
  saveSessionProgress(db, session(ids, { position: 3 }), true, at(4, 8, 5));
  expect(findResumableSession(db, 'ja', at(4, 9))).toBeNull();
  expect(loadSession(db, 's1')).toBeNull();
});

test('a session closed on purpose is not offered again', () => {
  const ids = threeCards();
  saveSessionProgress(db, session(ids), false, at(4, 8, 1));
  endSession(db, 's1', at(4, 8, 2));
  expect(findResumableSession(db, 'ja', at(4, 9))).toBeNull();
});

test('closing a session that never saved anything is harmless', () => {
  expect(() => endSession(db, 'never-saved', at(4, 8))).not.toThrow();
});

test('a session with every card answered has nothing to resume', () => {
  const ids = threeCards();
  saveSessionProgress(db, session(ids, { position: 3 }), false, at(4, 8, 5));
  expect(findResumableSession(db, 'ja', at(4, 9))).toBeNull();
});

test('a session from an earlier day is not offered (its queue is out of date)', () => {
  const ids = threeCards();
  saveSessionProgress(db, session(ids), false, at(3, 23, 50));
  expect(findResumableSession(db, 'ja', at(3, 23, 59))).not.toBeNull();
  expect(findResumableSession(db, 'ja', at(4, 0, 0))).toBeNull();
});

test('starting a new session ends the old unfinished one: only one is offered', () => {
  const ids = threeCards();
  saveSessionProgress(db, session(ids), false, at(4, 8));
  saveSessionProgress(db, session(ids, { id: 's2', position: 0 }), false, at(4, 8, 5));
  expect(findResumableSession(db, 'ja', at(4, 9))).toMatchObject({ id: 's2', cardsLeft: 3 });
  expect(loadSession(db, 's1')).toBeNull();
});

test('each learning language keeps its own session', () => {
  const ja = threeCards();
  const en = createCard(db, { term: 'gate', language: 'en' }, at(1, 8)).id;
  saveSessionProgress(db, session(ja), false, at(4, 8));
  saveSessionProgress(
    db,
    session([en], { id: 'e1', language: 'en', position: 0 }),
    false,
    at(4, 8),
  );
  expect(findResumableSession(db, 'ja', at(4, 9))?.id).toBe('s1');
  expect(findResumableSession(db, 'en', at(4, 9))?.id).toBe('e1');
});

test('cards deleted meanwhile are skipped and no remaining card is lost', () => {
  const [a, b, c] = threeCards();
  // Queue: a b c a (a was answered "Again"); a and b done, next is c.
  saveSessionProgress(db, session([a, b, c, a], { position: 2 }), false, at(4, 8));
  deleteCard(db, b, at(4, 8, 30));
  const loaded = loadSession(db, 's1');
  expect(loaded?.cards.map((card) => card.term)).toEqual(['改札', 'ホーム', '改札']);
  expect(loaded?.session.position).toBe(1); // still at ホーム
  expect(findResumableSession(db, 'ja', at(4, 9))?.cardsLeft).toBe(2);
});

test('if every remaining card was deleted, there is nothing to resume', () => {
  const [a, b, c] = threeCards();
  saveSessionProgress(db, session([a, b, c], { position: 1 }), false, at(4, 8));
  deleteCard(db, b, at(4, 8, 30));
  deleteCard(db, c, at(4, 8, 30));
  expect(findResumableSession(db, 'ja', at(4, 9))).toBeNull();
});

test('time saved in the background is kept', () => {
  const ids = threeCards();
  saveSessionProgress(db, session(ids), false, at(4, 8));
  saveSessionTime(db, 's1', 125_000, at(4, 8, 3));
  expect(loadSession(db, 's1')?.session.elapsedMs).toBe(125_000);
});

test('the last session end: none before one ends; answers do not change it; the latest end counts', () => {
  const ids = threeCards();
  expect(lastSessionEnd(db, 'ja')).toBeNull();
  saveSessionProgress(db, session(ids), false, at(4, 8, 1));
  saveSessionProgress(db, session(ids, { position: 2 }), false, at(4, 8, 2));
  expect(lastSessionEnd(db, 'ja')).toBeNull();
  saveSessionProgress(db, session(ids, { position: 3 }), true, at(4, 8, 5));
  expect(lastSessionEnd(db, 'ja')).toEqual(at(4, 8, 5));
  saveSessionProgress(db, session(ids, { id: 's2', position: 1 }), false, at(4, 9));
  endSession(db, 's2', at(4, 9, 10));
  expect(lastSessionEnd(db, 'ja')).toEqual(at(4, 9, 10));
  expect(lastSessionEnd(db, 'en')).toBeNull();
});
