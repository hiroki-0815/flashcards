// Data access for study plans (Phase 7B): Drizzle queries only, no rules.
import { and, eq, inArray } from 'drizzle-orm';

import { studyPlans, studyPlanTargets, type LearningLanguage } from '@/db/schema';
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
