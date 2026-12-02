// Test-only helper: a real in-memory SQLite database built from the real migration files.
// Never import this from app code (node:sqlite does not exist on the phone).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { migrateSafely, type SqlConnection } from './migrateSafely';

const MIGRATIONS_DIR = join(__dirname, 'migrations');

type JournalEntry = { idx: number; tag: string; when: number };

export function readJournal(): JournalEntry[] {
  const journal = JSON.parse(readFileSync(join(MIGRATIONS_DIR, 'meta', '_journal.json'), 'utf8'));
  return journal.entries;
}

export function readMigrationSql(tag: string): string {
  return readFileSync(join(MIGRATIONS_DIR, `${tag}.sql`), 'utf8');
}

/**
 * Applies migrations [from, to) exactly like Drizzle's expo-sqlite migrator does on the phone:
 * all pending migrations run inside ONE transaction (BEGIN … COMMIT), split on breakpoints.
 * Note: inside a transaction SQLite ignores `PRAGMA foreign_keys`, just like on the device.
 */
export function applyMigrations(db: DatabaseSync, from = 0, to = readJournal().length) {
  const pending = readJournal().slice(from, to);
  if (pending.length === 0) return;
  db.exec('BEGIN');
  try {
    for (const entry of pending) {
      for (const statement of readMigrationSql(entry.tag).split('--> statement-breakpoint')) {
        if (statement.trim()) db.exec(statement);
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export const nodeConnection = (db: DatabaseSync): SqlConnection => ({
  exec: (sql) => db.exec(sql),
  all: (sql) => db.prepare(sql).all(),
});

/** What the app does on launch: migrateSafely around Drizzle-style migrations [from, to). */
export function upgradeTestDb(db: DatabaseSync, from = 0, to?: number): Promise<void> {
  return migrateSafely(nodeConnection(db), () => applyMigrations(db, from, to));
}

/** Fresh in-memory DB with foreign keys on (as in src/db/client.ts), migrated up to `to`. */
export async function createTestDb(to?: number): Promise<DatabaseSync> {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  await upgradeTestDb(db, 0, to);
  return db;
}
