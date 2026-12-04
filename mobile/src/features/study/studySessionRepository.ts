// Data access for where study sessions stopped (study_sessions). Queries only.
import { and, desc, eq, isNull, max, ne } from 'drizzle-orm';

import { studySessions, type LearningLanguage } from '@/db/schema';
import type { DbOrTx } from '@/db/types';

export type StudySessionRow = typeof studySessions.$inferSelect;

/** Creates the row or replaces its progress (the session's id is made when it starts). */
export function upsertStudySession(db: DbOrTx, row: StudySessionRow) {
  const { id, startedAt: _startedAt, ...progress } = row;
  db.insert(studySessions)
    .values(row)
    .onConflictDoUpdate({ target: studySessions.id, set: progress })
    .run();
}

export function updateElapsed(db: DbOrTx, id: string, elapsedMs: number, now: Date) {
  db.update(studySessions)
    .set({ elapsedMs, updatedAt: now })
    .where(and(eq(studySessions.id, id), isNull(studySessions.endedAt)))
    .run();
}

/** Ends unfinished sessions of a language, except `keepId`. */
export function endOtherSessions(
  db: DbOrTx,
  language: LearningLanguage,
  keepId: string,
  now: Date,
) {
  db.update(studySessions)
    .set({ endedAt: now, updatedAt: now })
    .where(
      and(
        eq(studySessions.language, language),
        isNull(studySessions.endedAt),
        ne(studySessions.id, keepId),
      ),
    )
    .run();
}

export function endStudySession(db: DbOrTx, id: string, now: Date) {
  db.update(studySessions)
    .set({ endedAt: now, updatedAt: now })
    .where(and(eq(studySessions.id, id), isNull(studySessions.endedAt)))
    .run();
}

export function findStudySession(db: DbOrTx, id: string): StudySessionRow | undefined {
  return db.select().from(studySessions).where(eq(studySessions.id, id)).get();
}

/** The most recently updated unfinished session of a language. */
export function findLatestUnfinishedSession(
  db: DbOrTx,
  language: LearningLanguage,
): StudySessionRow | undefined {
  return db
    .select()
    .from(studySessions)
    .where(and(eq(studySessions.language, language), isNull(studySessions.endedAt)))
    .orderBy(desc(studySessions.updatedAt))
    .limit(1)
    .get();
}

/** When the language's most recent session ended (null if none has). */
export function findLastSessionEnd(db: DbOrTx, language: LearningLanguage): Date | null {
  const row = db
    .select({ at: max(studySessions.endedAt) })
    .from(studySessions)
    .where(eq(studySessions.language, language))
    .get();
  return row?.at ?? null;
}
