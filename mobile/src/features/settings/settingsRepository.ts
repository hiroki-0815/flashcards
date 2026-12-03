import { eq } from 'drizzle-orm';

import { appSettings } from '@/db/schema';
import type { DbOrTx } from '@/db/types';

/** The stored text for a setting, or null if it was never set. */
export function readSetting(db: DbOrTx, key: string): string | null {
  return db.select().from(appSettings).where(eq(appSettings.key, key)).get()?.value ?? null;
}

/** Forgets a setting (reads as never set). */
export function deleteSetting(db: DbOrTx, key: string) {
  db.delete(appSettings).where(eq(appSettings.key, key)).run();
}

/** Saves a setting, replacing any earlier value (one row per key). */
export function writeSetting(db: DbOrTx, key: string, value: string) {
  db.insert(appSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value } })
    .run();
}
