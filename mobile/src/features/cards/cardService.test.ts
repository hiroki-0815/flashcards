// Requirements: docs/product.md (decision log) and docs/development-plan.md (Task 1.3, §6).
import type { DatabaseSync } from 'node:sqlite';

import type { Db } from '@/db/types';
import { createTestDrizzle } from '@/db/testDb';
import { createFolder, deleteFolder, renameFolder } from '@/features/library/folderService';
import { getProgress, gradeCard } from '@/features/study/reviewService';
import { isAppError, type AppErrorCode } from '@/lib/errors';

import {
  countAllCards,
  createCard,
  deleteCard,
  deleteCards,
  findDuplicateCards,
  getCard,
  listAllCards,
  listCards,
  moveCard,
  moveCardTo,
  moveCards,
  updateCard,
} from './cardService';

const T0 = new Date(Date.UTC(2026, 11, 2, 7, 45)); // a morning commute
const T1 = new Date(T0.getTime() + 60_000);
const T2 = new Date(T0.getTime() + 120_000);

let db: Db;
let sqlite: DatabaseSync;

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
});

function addFolder(id: string, { deleted = false } = {}) {
  sqlite
    .prepare(
      'INSERT INTO folders (id, name, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?)',
    )
    .run(id, `Folder ${id}`, T0.getTime(), T0.getTime(), deleted ? T0.getTime() : null);
}

const count = (table: string) =>
  (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

const progressOf = (cardId: string) =>
  sqlite.prepare('SELECT * FROM review_states WHERE card_id = ?').get(cardId) as
    Record<string, unknown> | undefined;

function expectAppError(fn: () => unknown, code: AppErrorCode) {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(isAppError(caught, code)).toBe(true);
}

describe('createCard', () => {
  test('a new card goes to the Inbox when no folder is chosen', () => {
    const card = createCard(db, { term: '改札' }, T0);
    expect(card.folderId).toBeNull();
    expect(listCards(db, null).map((c) => c.id)).toEqual([card.id]);
  });

  test('a new card goes to the chosen folder, not the Inbox', () => {
    addFolder('food');
    const card = createCard(db, { term: 'お茶', folderId: 'food' }, T0);
    expect(listCards(db, 'food').map((c) => c.id)).toEqual([card.id]);
    expect(listCards(db, null)).toEqual([]);
  });

  test('every new card starts with a never-reviewed progress row that is due now', () => {
    const card = createCard(db, { term: '駅' }, T0);
    expect(progressOf(card.id)).toMatchObject({
      state: 0,
      reps: 0,
      lapses: 0,
      last_review: null,
      due: T0.getTime(),
    });
  });

  test.each([
    ['empty', ''],
    ['ASCII spaces', '   '],
    ['Japanese full-width spaces', '　　'],
    ['tabs and newlines', '\t\n'],
  ])('a term that is %s is rejected and nothing is saved', (_label, term) => {
    expectAppError(() => createCard(db, { term }, T0), 'card/term-empty');
    expect(count('cards')).toBe(0);
    expect(count('review_states')).toBe(0);
  });

  test('a folder that does not exist is rejected and nothing is saved', () => {
    expectAppError(() => createCard(db, { term: '駅', folderId: 'nope' }, T0), 'folder/not-found');
    expect(count('cards')).toBe(0);
    expect(count('review_states')).toBe(0);
  });

  test('a deleted folder cannot receive new cards', () => {
    addFolder('old', { deleted: true });
    expectAppError(() => createCard(db, { term: '駅', folderId: 'old' }, T0), 'folder/not-found');
    expect(count('cards')).toBe(0);
  });

  test('if saving the progress row fails, the card is not saved either (all or nothing)', () => {
    sqlite.exec(`CREATE TRIGGER fail_progress BEFORE INSERT ON review_states
                 BEGIN SELECT RAISE(ABORT, 'disk full'); END;`);
    expect(() => createCard(db, { term: '駅' }, T0)).toThrow('disk full');
    expect(count('cards')).toBe(0);
  });

  test('the term is trimmed but otherwise stored exactly as the user wrote it', () => {
    const card = createCard(db, { term: '　ｶﾞｲｺｸｼﾞﾝ ' }, T0);
    expect(card.term).toBe('ｶﾞｲｺｸｼﾞﾝ');
    expect(card.termNormalized).toBe('ガイコクジン');
  });

  test('a long Japanese sentence is accepted unchanged', () => {
    const sentence = '次の駅で乗り換えてください。お忘れ物のないようご注意ください。';
    expect(createCard(db, { term: sentence }, T0).term).toBe(sentence);
  });

  test('blank optional fields are stored as empty (null), filled ones are trimmed', () => {
    const card = createCard(
      db,
      { term: '改札', reading: ' かいさつ ', meaning: '   ', nuance: '', notes: '　' },
      T0,
    );
    expect(card).toMatchObject({ reading: 'かいさつ', meaning: null, nuance: null, notes: null });
  });

  test('blank example rows are dropped and the rest are trimmed', () => {
    const card = createCard(
      db,
      {
        term: '改札',
        examples: [
          { sentence: '', translation: ' ' },
          { sentence: ' 改札で待ってて。', translation: 'Wait at the ticket gate. ' },
        ],
      },
      T0,
    );
    expect(card.examples).toEqual([
      { sentence: '改札で待ってて。', translation: 'Wait at the ticket gate.' },
    ]);
  });

  test('an example keeps its kana reading (trimmed); a blank reading is not stored', () => {
    const card = createCard(
      db,
      {
        term: '改札',
        examples: [
          { sentence: '改札で待つ。', translation: 'Wait.', reading: ' かいさつでまつ。 ' },
          { sentence: '改札を出る。', translation: 'Leave.', reading: '  ' },
        ],
      },
      T0,
    );
    expect(getCard(db, card.id)!.examples).toEqual([
      { sentence: '改札で待つ。', translation: 'Wait.', reading: 'かいさつでまつ。' },
      { sentence: '改札を出る。', translation: 'Leave.' },
    ]);
  });

  test('an example with a translation but no Japanese is rejected, not silently dropped', () => {
    expectAppError(
      () =>
        createCard(
          db,
          { term: '改札', examples: [{ sentence: ' ', translation: 'Ticket gate' }] },
          T0,
        ),
      'card/example-missing-sentence',
    );
    expect(count('cards')).toBe(0);
  });

  test('the same word can be added twice (duplicates are warned about later, not blocked)', () => {
    createCard(db, { term: '駅' }, T0);
    createCard(db, { term: '駅' }, T1);
    expect(listCards(db, null)).toHaveLength(2);
  });

  test('each card gets its own unique ID', () => {
    const ids = new Set(Array.from({ length: 20 }, () => createCard(db, { term: '駅' }, T0).id));
    expect(ids.size).toBe(20);
  });

  test('cards created without a source are marked as manual', () => {
    expect(createCard(db, { term: '駅' }, T0).source).toBe('manual');
  });
});

describe('getCard and listCards', () => {
  test('an unknown ID returns null', () => {
    expect(getCard(db, 'missing')).toBeNull();
  });

  test('the Inbox lists newest cards first', () => {
    const older = createCard(db, { term: '駅' }, T0);
    const newer = createCard(db, { term: '電車' }, T1);
    expect(listCards(db, null).map((c) => c.id)).toEqual([newer.id, older.id]);
  });

  test('a folder lists only its own cards, not the Inbox or other folders', () => {
    addFolder('a');
    addFolder('b');
    const inA = createCard(db, { term: 'A', folderId: 'a' }, T0);
    createCard(db, { term: 'B', folderId: 'b' }, T0);
    createCard(db, { term: 'Inbox' }, T0);
    expect(listCards(db, 'a').map((c) => c.id)).toEqual([inA.id]);
  });
});

describe('updateCard', () => {
  test('editing content never resets learning progress', () => {
    const card = createCard(db, { term: '改札' }, T0);
    sqlite
      .prepare('UPDATE review_states SET reps = 9, lapses = 2, state = 2 WHERE card_id = ?')
      .run(card.id);
    const before = progressOf(card.id);

    updateCard(db, card.id, { term: '改札口', meaning: 'ticket gate' }, T1);

    expect(progressOf(card.id)).toEqual(before);
  });

  test('editing content does not move the card to another folder', () => {
    addFolder('station');
    const card = createCard(db, { term: '改札', folderId: 'station' }, T0);
    expect(updateCard(db, card.id, { meaning: 'ticket gate' }, T1).folderId).toBe('station');
  });

  test('fields that are not mentioned stay unchanged', () => {
    const card = createCard(db, { term: '改札', reading: 'かいさつ', notes: 'Shinjuku' }, T0);
    const updated = updateCard(db, card.id, { meaning: 'ticket gate' }, T1);
    expect(updated).toMatchObject({
      term: '改札',
      reading: 'かいさつ',
      notes: 'Shinjuku',
      meaning: 'ticket gate',
    });
  });

  test('a field can be cleared with null or blank text', () => {
    const card = createCard(db, { term: '改札', reading: 'かいさつ', notes: 'x' }, T0);
    const updated = updateCard(db, card.id, { reading: null, notes: '  ' }, T1);
    expect(updated).toMatchObject({ reading: null, notes: null });
  });

  test('changing the term also updates its search key', () => {
    const card = createCard(db, { term: '駅' }, T0);
    expect(updateCard(db, card.id, { term: 'ＪＲ' }, T1).termNormalized).toBe('jr');
  });

  test('a blank term is rejected and the card keeps its old content', () => {
    const card = createCard(db, { term: '改札' }, T0);
    expectAppError(
      () => updateCard(db, card.id, { term: '　', meaning: 'x' }, T1),
      'card/term-empty',
    );
    expect(getCard(db, card.id)).toMatchObject({ term: '改札', meaning: null });
  });

  test('an edit records when it happened, and keeps the creation time', () => {
    const card = createCard(db, { term: '改札' }, T0);
    const updated = updateCard(db, card.id, { meaning: 'ticket gate' }, T1);
    expect(updated.updatedAt).toEqual(T1);
    expect(updated.createdAt).toEqual(T0);
  });

  test('an unknown or deleted card cannot be edited', () => {
    expectAppError(() => updateCard(db, 'missing', { meaning: 'x' }, T1), 'card/not-found');
    const card = createCard(db, { term: '駅' }, T0);
    deleteCard(db, card.id, T1);
    expectAppError(() => updateCard(db, card.id, { meaning: 'x' }, T2), 'card/not-found');
  });
});

describe('deleteCard', () => {
  test('a deleted card disappears from the Inbox and from getCard', () => {
    const card = createCard(db, { term: '駅' }, T0);
    deleteCard(db, card.id, T1);
    expect(getCard(db, card.id)).toBeNull();
    expect(listCards(db, null)).toEqual([]);
  });

  test('deleting is soft: the row and its progress stay in the database (for sync and undo)', () => {
    const card = createCard(db, { term: '駅' }, T0);
    deleteCard(db, card.id, T1);
    expect(sqlite.prepare('SELECT deleted_at FROM cards WHERE id = ?').get(card.id)).toEqual({
      deleted_at: T1.getTime(),
    });
    expect(progressOf(card.id)).toBeDefined();
  });

  test('deleting twice (e.g. a double tap) is harmless and keeps the first deletion time', () => {
    const card = createCard(db, { term: '駅' }, T0);
    deleteCard(db, card.id, T1);
    expect(() => deleteCard(db, card.id, T2)).not.toThrow();
    expect(sqlite.prepare('SELECT deleted_at FROM cards WHERE id = ?').get(card.id)).toEqual({
      deleted_at: T1.getTime(),
    });
  });

  test('deleting an unknown card is an error', () => {
    expectAppError(() => deleteCard(db, 'missing', T1), 'card/not-found');
  });

  test('deleting one card leaves the others untouched', () => {
    const keep = createCard(db, { term: '電車' }, T0);
    const remove = createCard(db, { term: '駅' }, T0);
    deleteCard(db, remove.id, T1);
    expect(listCards(db, null).map((c) => c.id)).toEqual([keep.id]);
  });
});

describe('moveCard', () => {
  test('a card moves from the Inbox into a folder and leaves the Inbox', () => {
    addFolder('station');
    const card = createCard(db, { term: '改札' }, T0);
    moveCard(db, card.id, 'station', T1);
    expect(listCards(db, 'station').map((c) => c.id)).toEqual([card.id]);
    expect(listCards(db, null)).toEqual([]);
  });

  test('a card moves from a folder back to the Inbox', () => {
    addFolder('station');
    const card = createCard(db, { term: '改札', folderId: 'station' }, T0);
    expect(moveCard(db, card.id, null, T1).folderId).toBeNull();
  });

  test('moving never touches learning progress', () => {
    addFolder('a');
    addFolder('b');
    const card = createCard(db, { term: '改札', folderId: 'a' }, T0);
    sqlite
      .prepare('UPDATE review_states SET reps = 9, lapses = 3, state = 2 WHERE card_id = ?')
      .run(card.id);
    const before = progressOf(card.id);
    moveCard(db, card.id, 'b', T1);
    moveCard(db, card.id, null, T2);
    expect(progressOf(card.id)).toEqual(before);
  });

  test('moving keeps the content and creation time, and records when it moved', () => {
    addFolder('station');
    const card = createCard(
      db,
      {
        term: '改札',
        reading: 'かいさつ',
        examples: [{ sentence: '改札で。', translation: '' }],
        nuance: 'n',
      },
      T0,
    );
    const moved = moveCard(db, card.id, 'station', T1);
    expect(moved).toMatchObject({
      term: '改札',
      reading: 'かいさつ',
      examples: [{ sentence: '改札で。', translation: '' }],
      nuance: 'n',
      createdAt: T0,
      updatedAt: T1,
    });
  });

  test('moving to the folder it is already in changes nothing (not even the edit time)', () => {
    addFolder('station');
    const card = createCard(db, { term: '改札', folderId: 'station' }, T0);
    expect(moveCard(db, card.id, 'station', T1).updatedAt).toEqual(T0);
  });

  test('moving into a folder that does not exist or was deleted is rejected; the card stays', () => {
    addFolder('old', { deleted: true });
    const card = createCard(db, { term: '改札' }, T0);
    expectAppError(() => moveCard(db, card.id, 'nope', T1), 'folder/not-found');
    expectAppError(() => moveCard(db, card.id, 'old', T1), 'folder/not-found');
    expect(getCard(db, card.id)).toMatchObject({ folderId: null, updatedAt: T0 });
  });

  test('an unknown or deleted card cannot be moved', () => {
    addFolder('station');
    expectAppError(() => moveCard(db, 'missing', 'station', T1), 'card/not-found');
    const card = createCard(db, { term: '駅' }, T0);
    deleteCard(db, card.id, T1);
    expectAppError(() => moveCard(db, card.id, 'station', T2), 'card/not-found');
  });
});

describe('listAllCards / countAllCards (a whole library, e.g. for studying)', () => {
  test('every active card of the language, from the Inbox and all folders, newest first', () => {
    addFolder('station');
    createCard(db, { term: '駅' }, T0);
    createCard(db, { term: '改札', folderId: 'station' }, T1);
    createCard(db, { term: 'gate', language: 'en' }, T1);
    const gone = createCard(db, { term: '切符' }, T2);
    deleteCard(db, gone.id, T2);

    expect(listAllCards(db, 'ja').map((c) => c.term)).toEqual(['改札', '駅']);
    expect(countAllCards(db, 'ja')).toBe(2);
    expect(listAllCards(db, 'en').map((c) => c.term)).toEqual(['gate']);
    expect(countAllCards(db, 'en')).toBe(1);
  });

  test('an empty library has no cards', () => {
    expect(listAllCards(db, 'ja')).toEqual([]);
    expect(countAllCards(db, 'ja')).toBe(0);
  });
});

describe('duplicate warnings (5.3)', () => {
  const dupes = (term: string, reading: string | null = null, excludeId?: string) =>
    findDuplicateCards(db, 'ja', { term, reading }, excludeId);

  test('a saved word is found with the folder it is in', () => {
    const station = createFolder(db, '駅・電車', T0);
    createCard(db, { term: '改札', reading: 'かいさつ', folderId: station.id, language: 'ja' }, T0);
    expect(dupes('改札')).toEqual([
      expect.objectContaining({ term: '改札', reading: 'かいさつ', folderName: '駅・電車' }),
    ]);
  });

  test('a word in the Inbox has no folder name', () => {
    createCard(db, { term: 'カメラ', language: 'ja' }, T0);
    expect(dupes('ｶﾒﾗ')).toEqual([expect.objectContaining({ term: 'カメラ', folderName: null })]);
  });

  test('the folder name is the current one after a rename', () => {
    const f = createFolder(db, '駅', T0);
    createCard(db, { term: '改札', folderId: f.id, language: 'ja' }, T0);
    renameFolder(db, f.id, '駅・電車', T1);
    expect(dupes('改札')[0].folderName).toBe('駅・電車');
  });

  test('deleted cards and the other learning language are not duplicates', () => {
    const gone = createCard(db, { term: '改札', language: 'ja' }, T0);
    deleteCard(db, gone.id, T1);
    createCard(db, { term: '改札', language: 'en' }, T0);
    expect(dupes('改札')).toEqual([]);
  });

  test('the card being edited is left out', () => {
    const card = createCard(db, { term: '改札', language: 'ja' }, T0);
    expect(dupes('改札', null, card.id)).toEqual([]);
  });

  test('nothing typed, nothing found', () => {
    createCard(db, { term: '改札', language: 'ja' }, T0);
    expect(dupes('  ')).toEqual([]);
  });

  test('a duplicate can still be saved: it is only a warning', () => {
    createCard(db, { term: '改札', language: 'ja' }, T0);
    createCard(db, { term: '改札', language: 'ja' }, T1);
    expect(dupes('改札')).toHaveLength(2);
  });
});

describe('moving and deleting several cards (3.4)', () => {
  const add = (term: string, folderId: string | null = null) =>
    createCard(db, { term, folderId, language: 'ja' }, T0);
  const folderOf = (id: string) => getCard(db, id)!.folderId;

  test('the chosen cards move together; the others stay', () => {
    const station = createFolder(db, '駅', T0);
    const [a, b, c] = [add('改札'), add('切符'), add('傘')];
    expect(moveCards(db, [a.id, b.id], station.id, T1)).toBe(2);
    expect([folderOf(a.id), folderOf(b.id), folderOf(c.id)]).toEqual([
      station.id,
      station.id,
      null,
    ]);
  });

  test('moving keeps every card’s learning progress', () => {
    const station = createFolder(db, '駅', T0);
    const a = add('改札');
    gradeCard(db, a.id, 'good', T1);
    const before = getProgress(db, a.id);
    moveCards(db, [a.id], station.id, T2);
    expect(getProgress(db, a.id)).toEqual(before);
  });

  test('cards can move back to the Inbox', () => {
    const station = createFolder(db, '駅', T0);
    const a = add('改札', station.id);
    expect(moveCards(db, [a.id], null, T1)).toBe(1);
    expect(folderOf(a.id)).toBeNull();
  });

  test('cards already there, deleted meanwhile, unknown or listed twice are skipped', () => {
    const station = createFolder(db, '駅', T0);
    const there = add('駅', station.id);
    const gone = add('傘');
    deleteCard(db, gone.id, T1);
    const a = add('改札');
    expect(moveCards(db, [there.id, gone.id, 'no-such-card', a.id, a.id], station.id, T2)).toBe(1);
    expect(getCard(db, gone.id)).toBeNull(); // still deleted, not revived
  });

  test('a deleted target folder moves nothing', () => {
    const station = createFolder(db, '駅', T0);
    deleteFolder(db, station.id, T1);
    const a = add('改札');
    expectAppError(() => moveCards(db, [a.id], station.id, T2), 'folder/not-found');
    expect(folderOf(a.id)).toBeNull();
  });

  test('a folder of the other language’s library moves nothing, all or nothing', () => {
    const travel = createFolder(db, 'Travel', T0, 'en');
    const en = createCard(db, { term: 'gate', language: 'en' }, T0);
    const ja = add('改札');
    expectAppError(() => moveCards(db, [en.id, ja.id], travel.id, T1), 'folder/not-found');
    expect(folderOf(en.id)).toBeNull(); // rolled back, though it came first
  });

  test('nothing chosen, nothing changes', () => {
    expect(moveCards(db, [], null, T1)).toBe(0);
    expect(deleteCards(db, [], T1)).toBe(0);
  });

  test('the chosen cards are deleted together; the others stay', () => {
    const [a, b, c] = [add('改札'), add('切符'), add('傘')];
    expect(deleteCards(db, [a.id, b.id, b.id], T1)).toBe(2);
    expect(listCards(db, null, 'ja').map((card) => card.term)).toEqual(['傘']);
    expect(getCard(db, c.id)).not.toBeNull();
  });

  test('deleting again or deleting unknown cards is harmless', () => {
    const a = add('改札');
    deleteCards(db, [a.id], T1);
    expect(deleteCards(db, [a.id, 'no-such-card'], T2)).toBe(0);
  });

  test('deleted cards keep their rows and progress (for sync and undo later)', () => {
    const a = add('改札');
    gradeCard(db, a.id, 'good', T1);
    const before = getProgress(db, a.id);
    deleteCards(db, [a.id], T2);
    const row = sqlite.prepare('SELECT deleted_at FROM cards WHERE id = ?').get(a.id) as {
      deleted_at: number | null;
    };
    expect(row.deleted_at).not.toBeNull();
    expect(getProgress(db, a.id)).toEqual(before);
  });
});

describe('custom card order (3.7)', () => {
  const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
  const terms = (folderId: string | null = null) => listCards(db, folderId).map((c) => c.term);
  /** Creates cards one minute apart, so the last one is the newest. */
  const addCards = (names: string[], folderId: string | null = null) =>
    names.map((term, i) => createCard(db, { term, folderId }, at(i)));
  const idOf = (term: string) => listAllCards(db, 'ja').find((c) => c.term === term)!.id;
  /** Cards whose row was written by a reorder at `when`. */
  const touchedAt = (when: Date) =>
    (
      sqlite.prepare('SELECT term FROM cards WHERE updated_at = ?').all(when.getTime()) as {
        term: string;
      }[]
    ).map((r) => r.term);

  test('a list nobody reordered shows newest first', () => {
    addCards(['A', 'B', 'C']);
    expect(terms()).toEqual(['C', 'B', 'A']);
  });

  test('cards saved before custom order existed (all at position 0) still show newest first', () => {
    addCards(['A', 'B', 'C']);
    sqlite.prepare('UPDATE cards SET position = 0').run();
    expect(terms()).toEqual(['C', 'B', 'A']);
  });

  test('dragging a card down saves its new place', () => {
    addCards(['A', 'B', 'C']); // shown C, B, A
    expect(moveCardTo(db, idOf('C'), 2, at(10))).toBe(true);
    expect(terms()).toEqual(['B', 'A', 'C']);
  });

  test('dragging a card up saves its new place', () => {
    addCards(['A', 'B', 'C', 'D']); // shown D, C, B, A
    moveCardTo(db, idOf('A'), 1, at(10));
    expect(terms()).toEqual(['D', 'A', 'C', 'B']);
  });

  test('a card can be put first and last', () => {
    addCards(['A', 'B', 'C']); // C, B, A
    moveCardTo(db, idOf('A'), 0, at(10));
    expect(terms()).toEqual(['A', 'C', 'B']);
    moveCardTo(db, idOf('A'), 2, at(11));
    expect(terms()).toEqual(['C', 'B', 'A']);
  });

  test('a place past either end is clamped to the first or last place', () => {
    addCards(['A', 'B', 'C']); // C, B, A
    moveCardTo(db, idOf('B'), 99, at(10));
    expect(terms()).toEqual(['C', 'A', 'B']);
    moveCardTo(db, idOf('B'), -1, at(11));
    expect(terms()).toEqual(['B', 'C', 'A']);
  });

  test('dropping a card where it already is changes nothing', () => {
    addCards(['A', 'B', 'C']);
    expect(moveCardTo(db, idOf('B'), 1, at(10))).toBe(false);
    expect(touchedAt(at(10))).toEqual([]);
  });

  test('once a list has its own order, a later drop changes only the moved card', () => {
    addCards(['A', 'B', 'C', 'D', 'E']);
    moveCardTo(db, idOf('A'), 0, at(10)); // first drop: may number the list
    moveCardTo(db, idOf('E'), 3, at(11));
    expect(touchedAt(at(11))).toEqual(['E']);
    expect(terms()).toEqual(['A', 'D', 'C', 'E', 'B']);
  });

  test('many drops into the same gap keep the order right', () => {
    addCards(['A', 'B', 'C']); // C, B, A
    // Repeatedly put the card from the end between the first two: halving the gap each time,
    // until no number fits and the list is numbered again.
    for (let i = 0; i < 80; i++) {
      const list = listCards(db, null);
      moveCardTo(db, list[list.length - 1].id, 1, at(10 + i));
      const after = listCards(db, null);
      expect(after[1].id).toBe(list[list.length - 1].id);
      expect(after.map((c) => c.id).sort()).toEqual(list.map((c) => c.id).sort());
    }
  });

  test('a new card goes on top of a reordered list', () => {
    addCards(['A', 'B', 'C']);
    moveCardTo(db, idOf('C'), 2, at(10)); // B, A, C
    createCard(db, { term: 'D' }, at(11));
    expect(terms()).toEqual(['D', 'B', 'A', 'C']);
  });

  test('a card moved to another folder goes on top there', () => {
    addFolder('f1');
    addCards(['X', 'Y'], 'f1'); // Y, X
    addCards(['A']);
    moveCard(db, idOf('A'), 'f1', at(10));
    expect(terms('f1')).toEqual(['A', 'Y', 'X']);
  });

  test('several cards moved together go on top, in the order they had', () => {
    addFolder('f1');
    addCards(['X'], 'f1');
    addCards(['A', 'B', 'C']); // C, B, A
    moveCardTo(db, idOf('A'), 0, at(10)); // A, C, B
    moveCards(db, [idOf('B'), idOf('A')], 'f1', at(11));
    expect(terms('f1')).toEqual(['A', 'B', 'X']);
    expect(terms()).toEqual(['C']);
  });

  test('cards from a never-reordered list keep newest-first when moved together', () => {
    addFolder('f1');
    // Same position (as before custom order existed); ids sort the opposite way to dates, so
    // only the dates can give the right order.
    const insert = sqlite.prepare(
      'INSERT INTO cards (id, term, term_normalized, position, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)',
    );
    (
      [
        ['id-3', 'A', 0],
        ['id-2', 'B', 1],
        ['id-1', 'C', 2],
      ] as const
    ).forEach(([id, term, minute]) => {
      const when = at(minute).getTime();
      insert.run(id, term, term, when, when);
    });
    expect(terms()).toEqual(['C', 'B', 'A']);
    moveCards(db, ['id-3', 'id-1'], 'f1', at(10)); // chosen oldest first
    expect(terms('f1')).toEqual(['C', 'A']);
  });

  test('reordering only changes the order inside that list', () => {
    addFolder('f1');
    addCards(['X', 'Y'], 'f1');
    addCards(['A', 'B']);
    moveCardTo(db, idOf('B'), 1, at(10));
    expect(terms('f1')).toEqual(['Y', 'X']);
    expect(terms()).toEqual(['A', 'B']);
  });

  test('reordering keeps learning progress and content', () => {
    addCards(['A', 'B']);
    gradeCard(db, idOf('A'), 'good', at(5));
    const progressBefore = progressOf(idOf('A'));
    const cardBefore = getCard(db, idOf('A'))!;
    moveCardTo(db, idOf('A'), 0, at(10));
    expect(progressOf(idOf('A'))).toEqual(progressBefore);
    const { position: _p, updatedAt: _u, ...after } = getCard(db, idOf('A'))!;
    const { position: _p0, updatedAt: _u0, ...before } = cardBefore;
    expect(after).toEqual(before);
  });

  test('a deleted card cannot be reordered, and deleted cards do not count as places', () => {
    addCards(['A', 'B', 'C']); // C, B, A
    const b = idOf('B');
    deleteCard(db, b, at(5));
    expectAppError(() => moveCardTo(db, b, 0, at(10)), 'card/not-found');
    moveCardTo(db, idOf('A'), 0, at(11));
    expect(terms()).toEqual(['A', 'C']);
  });

  test('order is the same for each learning language’s own Inbox', () => {
    createCard(db, { term: 'apple', language: 'en' }, at(0));
    addCards(['A', 'B']);
    moveCardTo(db, idOf('A'), 0, at(10));
    expect(terms()).toEqual(['A', 'B']);
    expect(listCards(db, null, 'en').map((c) => c.term)).toEqual(['apple']);
  });
});
