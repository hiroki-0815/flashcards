// Data access for study plans (Phase 7B): Drizzle queries only, no rules.
import { and, desc, eq, gt, gte, inArray, isNull, lt, ne, sql } from 'drizzle-orm';

import {
  cards,
  reviewLogs,
  reviewStates,
  studyPlanCards,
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

/** The card ids a 'words' plan lists (deleted cards included: they are filtered when read). */
export function listPlanCardIds(db: DbOrTx, planId: string): string[] {
  return db
    .select({ cardId: studyPlanCards.cardId })
    .from(studyPlanCards)
    .where(eq(studyPlanCards.planId, planId))
    .all()
    .map((row) => row.cardId);
}

/** Replaces a plan's listed words (none for a whole-folder plan). */
export function replacePlanCards(
  db: DbOrTx,
  planId: string,
  rows: (typeof studyPlanCards.$inferInsert)[],
) {
  db.delete(studyPlanCards).where(eq(studyPlanCards.planId, planId)).run();
  // In chunks: SQLite limits the number of values in one statement.
  for (let i = 0; i < rows.length; i += 200) {
    db.insert(studyPlanCards)
      .values(rows.slice(i, i + 200))
      .run();
  }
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

/**
 * Every answer of the language's cards in order (by card, then time, then the order saved):
 * what each answer left (its stability, the next answer's stage before). Deleted cards left
 * out: they are no longer in any goal.
 */
export function listAnswerStages(db: DbOrTx, language: LearningLanguage) {
  return db
    .select({
      cardId: reviewLogs.cardId,
      stability: reviewLogs.stability,
      stateBefore: reviewLogs.stateBefore,
    })
    .from(reviewLogs)
    .innerJoin(cards, eq(cards.id, reviewLogs.cardId))
    .where(and(eq(cards.language, language), isNull(cards.deletedAt)))
    .orderBy(reviewLogs.cardId, reviewLogs.reviewedAt, sql`review_logs.rowid`)
    .all();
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

/**
 * The language's answers since `since` with what calibration reads (rating, stage before, memory
 * stability after): how well the learner really recalls compared with FSRS's prediction.
 */
export function listReviewHistory(db: DbOrTx, language: LearningLanguage, since: Date) {
  return db
    .select({
      cardId: reviewLogs.cardId,
      rating: reviewLogs.rating,
      stateBefore: reviewLogs.stateBefore,
      stability: reviewLogs.stability,
      reviewedAt: reviewLogs.reviewedAt,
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

/**
 * Records a memory milestone reached by an active plan, in one statement (atomic, and the same
 * call twice changes nothing): the milestone only goes up; at 100 the plan is completed, with
 * its time. A paused or finished plan is left alone.
 */
export function raisePlanMilestone(db: DbOrTx, planId: string, milestone: number, now: Date) {
  db.update(studyPlans)
    .set({
      memoryMilestone: milestone,
      ...(milestone === 100 ? { status: 'completed' as const, endedAt: now } : {}),
      updatedAt: now,
    })
    .where(
      and(
        eq(studyPlans.id, planId),
        eq(studyPlans.status, 'active'),
        lt(studyPlans.memoryMilestone, milestone),
      ),
    )
    .run();
}

/** The language's most recent plan with a milestone reached but not yet celebrated. */
export function findUncelebratedPlan(db: DbOrTx, language: LearningLanguage): PlanRow | undefined {
  return db
    .select()
    .from(studyPlans)
    .where(
      and(
        eq(studyPlans.language, language),
        inArray(studyPlans.status, ['active', 'paused', 'completed']),
        gt(studyPlans.memoryMilestone, studyPlans.celebratedMilestone),
      ),
    )
    .orderBy(desc(studyPlans.updatedAt))
    .limit(1)
    .get();
}

/** Marks a milestone as celebrated (never lowers it; repeating it changes nothing). */
export function markPlanCelebrated(db: DbOrTx, planId: string, milestone: number) {
  db.update(studyPlans)
    .set({ celebratedMilestone: sql`MAX(${studyPlans.celebratedMilestone}, ${milestone})` })
    .where(eq(studyPlans.id, planId))
    .run();
}

/** The language's most recently completed plan, if any. */
export function findLastCompletedPlan(db: DbOrTx, language: LearningLanguage): PlanRow | undefined {
  return db
    .select()
    .from(studyPlans)
    .where(and(eq(studyPlans.language, language), eq(studyPlans.status, 'completed')))
    .orderBy(desc(studyPlans.endedAt))
    .limit(1)
    .get();
}
