// SQLite's documented procedure for schema changes (https://www.sqlite.org/lang_altertable.html):
// foreign keys must be switched off OUTSIDE the migration transaction. Drizzle runs migrations
// inside BEGIN … COMMIT, where `PRAGMA foreign_keys=OFF` in a migration file is silently ignored,
// so a generated table rebuild (DROP TABLE cards) would cascade-delete all learning progress.

/** The two operations needed, so the same procedure runs on the phone and in tests. */
export type SqlConnection = {
  exec(sql: string): void;
  all(sql: string): unknown[];
};

export class ForeignKeyViolationError extends Error {
  constructor(public readonly violations: unknown[]) {
    super(`Migration left ${violations.length} broken reference(s) between tables.`);
    this.name = 'ForeignKeyViolationError';
  }
}

/**
 * Runs `migrate` with foreign keys off, then verifies no row points to a missing row,
 * and always switches foreign keys back on.
 */
export async function migrateSafely(
  connection: SqlConnection,
  migrate: () => Promise<void> | void,
): Promise<void> {
  connection.exec('PRAGMA foreign_keys = OFF;');
  try {
    await migrate();
    const violations = connection.all('PRAGMA foreign_key_check;');
    if (violations.length > 0) throw new ForeignKeyViolationError(violations);
  } finally {
    connection.exec('PRAGMA foreign_keys = ON;');
  }
}
