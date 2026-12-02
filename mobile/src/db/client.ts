import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync } from 'expo-sqlite';

import type { SqlConnection } from './migrateSafely';
import * as schema from './schema';

const DATABASE_NAME = 'flashcards.db';

// enableChangeListener lets Drizzle's useLiveQuery re-render screens when data changes.
const sqlite = openDatabaseSync(DATABASE_NAME, { enableChangeListener: true });

// SQLite ignores foreign keys unless enabled per connection.
sqlite.execSync('PRAGMA foreign_keys = ON;');

export const db = drizzle(sqlite, { schema });

/** Raw connection used by migrateSafely (PRAGMAs run outside Drizzle's transaction). */
export const sqliteConnection: SqlConnection = {
  exec: (sql) => sqlite.execSync(sql),
  all: (sql) => sqlite.getAllSync(sql),
};
