// Test-only helper: a real in-memory SQLite database built from the real migration files.
// Never import this from app code (node:sqlite does not exist on the phone).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { drizzle } from 'drizzle-orm/expo-sqlite/driver';

import { migrateSafely, type SqlConnection } from './migrateSafely';
import * as schema from './schema';
import type { Db } from './types';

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

/**
 * The phone's native `expo-sqlite` API (only the methods Drizzle's driver calls), backed by
 * node:sqlite. Everything above it — Drizzle's expo driver, its sync transactions, our
 * services and repositories — is the exact production code.
 */
function expoSqliteOnNode(sqlite: DatabaseSync) {
  return {
    prepareSync(sql: string) {
      const statement = sqlite.prepare(sql);
      const rowsStatement = sqlite.prepare(sql);
      rowsStatement.setReturnArrays(true);
      // Node's SQLite accepts only numbers, strings, null, bigint and bytes, like expo-sqlite.
      type Params = Parameters<typeof statement.all>;
      return {
        // Drizzle reads `changes` after writes and calls getAllSync/getFirstSync for reads,
        // so each path executes the statement exactly once.
        executeSync(params: unknown[]) {
          const p = params as Params;
          return {
            get changes() {
              return Number(statement.run(...p).changes);
            },
            lastInsertRowId: 0,
            getAllSync: () => statement.all(...p),
            getFirstSync: () => statement.get(...p) ?? null,
          };
        },
        executeForRawResultSync(params: unknown[]) {
          return { getAllSync: () => rowsStatement.all(...(params as Params)) };
        },
      };
    },
  };
}

/** Real Drizzle database (production driver + real migrations) for service/repository tests. */
export async function createTestDrizzle(): Promise<{ db: Db; sqlite: DatabaseSync }> {
  const sqlite = await createTestDb();
  return { db: drizzleFor(sqlite), sqlite };
}

/** The app's Drizzle database over an existing test database (e.g. one just upgraded). */
export function drizzleFor(sqlite: DatabaseSync): Db {
  // The fake implements only what Drizzle's expo driver uses; the cast is limited to here.
  return drizzle(expoSqliteOnNode(sqlite) as unknown as Parameters<typeof drizzle>[0], {
    schema,
  });
}
