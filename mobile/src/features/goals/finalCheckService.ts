// A goal's final check (Phase 7B P7): on its last day, one pass through every card of the
// goal. Answers are real recall attempts (FSRS uses them as usual); the result comes from
// the answers recorded with the check's session.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import type { Card } from '@/features/cards/cardRepository';

import { daysBetween, toDayKey } from './goalPlan';
import { findLatestFinalCheck, listSessionAnswers } from './goalRepository';
import { getGoal, goalCards, type StudyGoal } from './goalService';

export type FinalCheckResult = {
  /** Cards in the check. */
  total: number;
  /** Cards answered so far (first answer each). */
  checked: number;
  /** Of those, answered Hard, Good or Easy (not Again) the first time. */
  recalled: number;
  finished: boolean;
};

/**
 * The final check is offered from the goal's last day on (while the goal is current). An
 * adaptive goal has no last day: no final check.
 */
export function finalCheckOpen(goal: StudyGoal, now: Date): boolean {
  return (
    goal.finalCheck &&
    goal.status === 'active' &&
    goal.deadline !== null &&
    daysBetween(toDayKey(now), goal.deadline) <= 0
  );
}

/** The goal's cards for its final check: each once, oldest added first. */
export function getFinalCheckCards(db: Db, language: LearningLanguage, planId: string): Card[] {
  const goal = getGoal(db, language);
  if (!goal || goal.id !== planId) return [];
  return goalCards(db, language, goal)
    .map((row) => row.card)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
}

/** The latest final check of a goal, or null if none was started. */
export function getFinalCheckResult(db: Db, planId: string): FinalCheckResult | null {
  const session = findLatestFinalCheck(db, planId);
  if (!session) return null;
  const inCheck = new Set(session.cardIds);
  const first = new Map<string, number>();
  for (const answer of listSessionAnswers(db, session.id)) {
    if (!first.has(answer.cardId)) first.set(answer.cardId, answer.rating);
  }
  return {
    total: inCheck.size,
    checked: first.size,
    recalled: [...first.values()].filter((rating) => rating >= 2).length,
    finished: session.endedAt !== null && first.size >= inCheck.size,
  };
}
