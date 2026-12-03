import type { DatabaseSync } from 'node:sqlite';

import type { Db } from '@/db/types';
import { createTestDrizzle } from '@/db/testDb';

import { inboxCardCountQuery } from './cardRepository';
import { createCard, deleteCard } from './cardService';

let db: Db;
let sqlite: DatabaseSync;

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
});

const inboxCount = () => inboxCardCountQuery(db).get()?.value;

describe('inboxCardCountQuery', () => {
  test('an empty library has 0 Inbox cards', () => {
    expect(inboxCount()).toBe(0);
  });

  test('counts only cards that are in the Inbox and not deleted', () => {
    sqlite
      .prepare('INSERT INTO folders (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run('f', 'Station', 0, 0);
    createCard(db, { term: '駅' });
    createCard(db, { term: '電車' });
    createCard(db, { term: '改札', folderId: 'f' });
    deleteCard(db, createCard(db, { term: '終点' }).id);
    expect(inboxCount()).toBe(2);
  });
});
