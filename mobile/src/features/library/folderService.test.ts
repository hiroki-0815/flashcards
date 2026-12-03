// Requirements: docs/product.md decision log (deleting a folder moves its cards to the Inbox,
// progress kept) and the Task 3.1 naming rules (not empty, ≤ 50 characters, unique ignoring
// case and full/half width).
import type { DatabaseSync } from 'node:sqlite';

import type { Db } from '@/db/types';
import { createTestDrizzle } from '@/db/testDb';
import { createCard, getCard, listCards } from '@/features/cards/cardService';
import { isAppError, type AppErrorCode } from '@/lib/errors';

import { countInboxCards, listRootFolderSummaries } from './folderRepository';
import { createFolder, deleteFolder, getFolder, renameFolder } from './folderService';

const T0 = new Date(Date.UTC(2026, 11, 3, 8, 0));
const T1 = new Date(T0.getTime() + 60_000);
const T2 = new Date(T0.getTime() + 120_000);

let db: Db;
let sqlite: DatabaseSync;

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
});

function expectAppError(fn: () => unknown, code: AppErrorCode) {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(isAppError(caught, code)).toBe(true);
}

const folderCount = () =>
  (sqlite.prepare('SELECT count(*) AS n FROM folders').get() as { n: number }).n;

const progressOf = (cardId: string) =>
  sqlite.prepare('SELECT * FROM review_states WHERE card_id = ?').get(cardId);

/** Inserts a subfolder directly (creating subfolders arrives in Task 3.2). */
function addSubfolder(id: string, parentId: string) {
  sqlite
    .prepare(
      'INSERT INTO folders (id, parent_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    )
    .run(id, parentId, `Sub ${id}`, T0.getTime(), T0.getTime());
}

describe('createFolder', () => {
  test('a new folder is a top-level folder with the trimmed name', () => {
    const folder = createFolder(db, '  駅 ', T0);
    expect(folder).toMatchObject({ name: '駅', parentId: null, deletedAt: null });
    expect(getFolder(db, folder.id)?.name).toBe('駅');
  });

  test('runs of spaces inside the name become one space', () => {
    expect(createFolder(db, 'JR　 lines', T0).name).toBe('JR lines');
  });

  test.each([
    ['empty', ''],
    ['spaces', '   '],
    ['full-width spaces', '　　'],
  ])('an %s name is rejected and nothing is created', (_label, name) => {
    expectAppError(() => createFolder(db, name, T0), 'folder/name-empty');
    expect(folderCount()).toBe(0);
  });

  test('a name of exactly 50 characters is allowed; 51 is rejected', () => {
    expect(createFolder(db, 'あ'.repeat(50), T0).name).toHaveLength(50);
    expectAppError(() => createFolder(db, 'い'.repeat(51), T0), 'folder/name-too-long');
  });

  test('an emoji counts as one character, not two', () => {
    expect(() => createFolder(db, '📁'.repeat(50), T0)).not.toThrow();
  });

  test.each([
    ['the same name', '駅', '駅'],
    ['different case', 'Station', 'station'],
    ['full-width letters', 'Station', 'Ｓｔａｔｉｏｎ'],
    ['half-width katakana', 'カタカナ', 'ｶﾀｶﾅ'],
    ['extra spaces', 'JR lines', ' JR  lines '],
  ])('a second folder with %s is rejected', (_label, first, second) => {
    createFolder(db, first, T0);
    expectAppError(() => createFolder(db, second, T1), 'folder/name-taken');
    expect(folderCount()).toBe(1);
  });

  test('hiragana and katakana spellings are different names', () => {
    createFolder(db, 'えき', T0);
    expect(() => createFolder(db, 'エキ', T1)).not.toThrow();
  });

  test('the name of a deleted folder can be used again', () => {
    deleteFolder(db, createFolder(db, '駅', T0).id, T1);
    expect(() => createFolder(db, '駅', T2)).not.toThrow();
  });

  test('a subfolder name does not block a top-level folder with the same name', () => {
    const parent = createFolder(db, 'Travel', T0);
    addSubfolder('sub', parent.id);
    sqlite.prepare("UPDATE folders SET name = 'Station' WHERE id = 'sub'").run();
    expect(() => createFolder(db, 'Station', T1)).not.toThrow();
  });
});

describe('renameFolder', () => {
  test('renaming changes the name and keeps the cards inside', () => {
    const folder = createFolder(db, 'Station', T0);
    const card = createCard(db, { term: '改札', folderId: folder.id }, T0);
    renameFolder(db, folder.id, '駅', T1);
    expect(getFolder(db, folder.id)).toMatchObject({ name: '駅', updatedAt: T1, createdAt: T0 });
    expect(listCards(db, folder.id).map((c) => c.id)).toEqual([card.id]);
  });

  test('changing only the case of its own name is allowed', () => {
    const folder = createFolder(db, 'station', T0);
    expect(renameFolder(db, folder.id, 'Station', T1).name).toBe('Station');
  });

  test('renaming to another folder’s name is rejected and the old name stays', () => {
    createFolder(db, 'Station', T0);
    const food = createFolder(db, 'Food', T0);
    expectAppError(() => renameFolder(db, food.id, 'STATION', T1), 'folder/name-taken');
    expect(getFolder(db, food.id)?.name).toBe('Food');
  });

  test('an empty new name is rejected and the old name stays', () => {
    const folder = createFolder(db, 'Food', T0);
    expectAppError(() => renameFolder(db, folder.id, ' ', T1), 'folder/name-empty');
    expect(getFolder(db, folder.id)?.name).toBe('Food');
  });

  test('an unknown or deleted folder cannot be renamed', () => {
    expectAppError(() => renameFolder(db, 'missing', 'X', T1), 'folder/not-found');
    const folder = createFolder(db, 'Food', T0);
    deleteFolder(db, folder.id, T1);
    expectAppError(() => renameFolder(db, folder.id, 'X', T2), 'folder/not-found');
  });
});

describe('deleteFolder', () => {
  test('its cards move to the Inbox with their learning progress unchanged', () => {
    const folder = createFolder(db, 'Station', T0);
    const card = createCard(db, { term: '改札', folderId: folder.id }, T0);
    sqlite
      .prepare('UPDATE review_states SET reps = 5, lapses = 1, state = 2 WHERE card_id = ?')
      .run(card.id);
    const progressBefore = progressOf(card.id);

    deleteFolder(db, folder.id, T1);

    expect(getCard(db, card.id)).toMatchObject({ folderId: null, term: '改札', updatedAt: T1 });
    expect(progressOf(card.id)).toEqual(progressBefore);
    expect(getFolder(db, folder.id)).toBeNull();
  });

  test('cards in other folders and in the Inbox are not touched', () => {
    const doomed = createFolder(db, 'Old', T0);
    const kept = createFolder(db, 'Food', T0);
    const inKept = createCard(db, { term: 'お茶', folderId: kept.id }, T0);
    const inInbox = createCard(db, { term: '駅' }, T0);
    deleteFolder(db, doomed.id, T1);
    expect(getCard(db, inKept.id)).toMatchObject({ folderId: kept.id, updatedAt: T0 });
    expect(getCard(db, inInbox.id)?.updatedAt).toEqual(T0);
  });

  test('subfolders at any depth are deleted too, and all their cards reach the Inbox', () => {
    const root = createFolder(db, 'Travel', T0);
    addSubfolder('child', root.id);
    addSubfolder('grandchild', 'child');
    const cards = [root.id, 'child', 'grandchild'].map((folderId, i) =>
      createCard(db, { term: `card ${i}`, folderId }, T0),
    );
    deleteFolder(db, root.id, T1);
    for (const card of cards) expect(getCard(db, card.id)?.folderId).toBeNull();
    expect(getFolder(db, 'child')).toBeNull();
    expect(getFolder(db, 'grandchild')).toBeNull();
  });

  test('already deleted cards stay deleted (they do not come back in the Inbox)', () => {
    const folder = createFolder(db, 'Old', T0);
    const gone = createCard(db, { term: '終点', folderId: folder.id }, T0);
    sqlite.prepare('UPDATE cards SET deleted_at = ? WHERE id = ?').run(T0.getTime(), gone.id);
    deleteFolder(db, folder.id, T1);
    expect(listCards(db, null)).toEqual([]);
  });

  test('deleting is soft: the folder row is kept (for sync and undo)', () => {
    const folder = createFolder(db, 'Old', T0);
    deleteFolder(db, folder.id, T1);
    expect(sqlite.prepare('SELECT deleted_at FROM folders WHERE id = ?').get(folder.id)).toEqual({
      deleted_at: T1.getTime(),
    });
  });

  test('deleting twice (e.g. a double tap) is harmless and keeps the first deletion time', () => {
    const folder = createFolder(db, 'Old', T0);
    deleteFolder(db, folder.id, T1);
    expect(() => deleteFolder(db, folder.id, T2)).not.toThrow();
    expect(sqlite.prepare('SELECT deleted_at FROM folders WHERE id = ?').get(folder.id)).toEqual({
      deleted_at: T1.getTime(),
    });
  });

  test('deleting an unknown folder is an error', () => {
    expectAppError(() => deleteFolder(db, 'missing', T1), 'folder/not-found');
  });

  test('if moving the cards fails, the folder is not deleted either (all or nothing)', () => {
    const folder = createFolder(db, 'Station', T0);
    const card = createCard(db, { term: '改札', folderId: folder.id }, T0);
    sqlite.exec(`CREATE TRIGGER fail BEFORE UPDATE OF folder_id ON cards
                 BEGIN SELECT RAISE(ABORT, 'disk full'); END;`);
    expect(() => deleteFolder(db, folder.id, T1)).toThrow('disk full');
    expect(getFolder(db, folder.id)).not.toBeNull();
    expect(getCard(db, card.id)?.folderId).toBe(folder.id);
  });
});

describe('library overview queries', () => {
  test('top-level folders are sorted by name, ignoring case, with their active card counts', () => {
    const food = createFolder(db, 'food', T0);
    const station = createFolder(db, 'Station', T0);
    createFolder(db, 'Art', T0);
    createCard(db, { term: 'お茶', folderId: food.id }, T0);
    createCard(db, { term: '駅', folderId: station.id }, T0);
    const gone = createCard(db, { term: '改札', folderId: station.id }, T0);
    sqlite.prepare('UPDATE cards SET deleted_at = 1 WHERE id = ?').run(gone.id);

    expect(
      listRootFolderSummaries(db, 'ja').map(({ name, cardCount }) => [name, cardCount]),
    ).toEqual([
      ['Art', 0],
      ['food', 1],
      ['Station', 1],
    ]);
  });

  test('deleted folders and subfolders are not listed at the top level', () => {
    const root = createFolder(db, 'Travel', T0);
    addSubfolder('sub', root.id);
    deleteFolder(db, createFolder(db, 'Old', T0).id, T1);
    expect(listRootFolderSummaries(db, 'ja').map((f) => f.name)).toEqual(['Travel']);
  });

  test('the Inbox count includes only active cards without a folder', () => {
    const folder = createFolder(db, 'Food', T0);
    createCard(db, { term: '駅' }, T0);
    createCard(db, { term: 'お茶', folderId: folder.id }, T0);
    const gone = createCard(db, { term: '改札' }, T0);
    sqlite.prepare('UPDATE cards SET deleted_at = 1 WHERE id = ?').run(gone.id);
    expect(countInboxCards(db, 'ja')).toBe(1);
  });
});
