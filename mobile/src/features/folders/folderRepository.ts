import { and, eq, isNull } from 'drizzle-orm';

import { folders } from '@/db/schema';
import type { DbOrTx } from '@/db/types';

/** A folder that exists and is not deleted, or undefined. */
export function findActiveFolder(db: DbOrTx, id: string) {
  return db
    .select()
    .from(folders)
    .where(and(eq(folders.id, id), isNull(folders.deletedAt)))
    .get();
}
