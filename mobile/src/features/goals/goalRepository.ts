// Data access for study plans (Phase 7B): Drizzle queries only, no rules.
import { and, desc, eq, gte, inArray, isNull, ne } from 'drizzle-orm';

import {
  cards,
  reviewLogs,
  reviewStates,
  studyPlans,
  studyPlanTargets,
  studySessions,
  type LearningLanguage,
} from '@/db/schema';
import type { DbOrTx } from '@/db/types';

export type PlanRow = typeof studyPlans.$inferSelect;
export type PlanTargetRow = typeof studyPlanTargets.$inferSelect;

/** The language's current plan (active or paused), if any. */
export function findCurrentPlan(db: DbOrTx, language: LearningLanguage): PlanRow | undefined {
  return db
    .select()
    .from(studyPlans)
    .where(and(eq(studyPlans.language, language), inArray(studyPlans.status, ['active', 'paused'])))
    .get();
}

export function listPlanTargets(db: DbOrTx, planId: string): PlanTargetRow[] {
  return db.select().from(studyPlanTargets).where(eq(studyPlanTargets.planId, planId)).all();
}

export function insertPlan(db: DbOrTx, row: typeof studyPlans.$inferInsert) {
  db.insert(studyPlans).values(row).run();
}

export function updatePlan(
  db: DbOrTx,
  id: string,
  patch: Partial<Omit<typeof studyPlans.$inferInsert, 'id' | 'language' | 'createdAt'>>,
) {
  db.update(studyPlans).set(patch).where(eq(studyPlans.id, id)).run();
}

/** Replaces a plan's targets. */
export function replacePlanTargets(
  db: DbOrTx,
  planId: string,
  targets: (typeof studyPlanTargets.$inferInsert)[],
) {
  db.delete(studyPlanTargets).where(eq(studyPlanTargets.planId, planId)).run();
  if (targets.length > 0) db.insert(studyPlanTargets).values(targets).run();
}

/** Progress rows of the language's active cards that were studied at least once. */
export function listStartedProgress(db: DbOrTx, language: LearningLanguage) {
  return db
    .select({ state: reviewStates })
    .from(reviewStates)
    .innerJoin(cards, eq(cards.id, reviewStates.cardId))
    .where(and(eq(cards.language, language), isNull(cards.deletedAt), ne(reviewStates.state, 0)))
    .all()
    .map((row) => row.state);
}

/** The language's answers since `since` (any card, also deleted ones: the pace was real). */
export function listAnswersSince(db: DbOrTx, language: LearningLanguage, since: Date) {
  return db
    .select({
      cardId: reviewLogs.cardId,
      at: reviewLogs.reviewedAt,
      stateBefore: reviewLogs.stateBefore,
      dueBefore: reviewLogs.dueBefore,
    })
    .from(reviewLogs)
    .innerJoin(cards, eq(cards.id, reviewLogs.cardId))
    .where(and(eq(cards.language, language), gte(reviewLogs.reviewedAt, since)))
    .all();
}

/** A goal's latest final-check session, if any. */
export function findLatestFinalCheck(db: DbOrTx, planId: string) {
  return db
    .select()
    .from(studySessions)
    .where(and(eq(studySessions.planId, planId), eq(studySessions.purpose, 'final-check')))
    .orderBy(desc(studySessions.startedAt))
    .get();
}

/** Answers given in a session, oldest first. */
export function listSessionAnswers(db: DbOrTx, sessionId: string) {
  return db
    .select({ cardId: reviewLogs.cardId, rating: reviewLogs.rating })
    .from(reviewLogs)
    .where(eq(reviewLogs.sessionId, sessionId))
    .orderBy(reviewLogs.reviewedAt)
    .all();
}
