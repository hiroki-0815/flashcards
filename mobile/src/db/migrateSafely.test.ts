// The safety procedure around migrations (see migrateSafely.ts for why it exists).
import { DatabaseSync } from 'node:sqlite';

import { ForeignKeyViolationError, migrateSafely } from './migrateSafely';
import { createTestDb, nodeConnection } from './testDb';

const NOW = Date.UTC(2026, 11, 2);

const foreignKeysOn = (db: DatabaseSync) =>
  (db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys === 1;

describe('migrateSafely', () => {
  test('foreign keys are switched back on after a successful migration', async () => {
    const db = await createTestDb();
    await migrateSafely(nodeConnection(db), () => {});
    expect(foreignKeysOn(db)).toBe(true);
  });

  test('foreign keys are switched back on even when the migration fails', async () => {
    const db = await createTestDb();
    await expect(
      migrateSafely(nodeConnection(db), () => {
        throw new Error('broken migration');
      }),
    ).rejects.toThrow('broken migration');
    expect(foreignKeysOn(db)).toBe(true);
  });

  test('foreign keys are off while the migration runs (so table rebuilds cannot cascade)', async () => {
    const db = await createTestDb();
    let duringMigration: boolean | undefined;
    await migrateSafely(nodeConnection(db), () => {
      duringMigration = foreignKeysOn(db);
    });
    expect(duringMigration).toBe(false);
  });

  test('rejects a migration that leaves a card pointing to a missing folder', async () => {
    const db = await createTestDb();
    const result = migrateSafely(nodeConnection(db), () => {
      db.prepare(
        'INSERT INTO cards (id, folder_id, term, term_normalized, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run('c1', 'no-such-folder', '駅', '駅', NOW, NOW);
    });
    await expect(result).rejects.toBeInstanceOf(ForeignKeyViolationError);
  });
});
