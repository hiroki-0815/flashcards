// Goal completion (C10): a goal is completed when every one of its words has "memory
// established" (記憶の定着; study/memory.ts), a product-defined learning milestone, not a
// guarantee. An all-word goal (P4b) instead when every word has been memorized at least once
// and at least 95% are memorized on the same day (`allWordMilestoneOf`). On the way, 90% and 95% are milestones too. Each milestone is recorded once and
// celebrated once; completion is final (a word forgotten later never reopens the goal) and
// changes nothing about the words: their reviews go on as always.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';

import { toDayKey, type DayKey } from './goalPlan';
import {
  findLastCompletedPlan,
  findUncelebratedPlan,
  listAnswerStages,
  listStartedProgress,
  markPlanCelebrated,
  raisePlanMilestone,
} from './goalRepository';
import { countsForGoal, getGoal, goalCards, saveGoal, toGoal, type GoalCards } from './goalService';
import { memorizedOnce } from './memorizedOnce';
import { COMPLETION_HELD } from './memorization';

/** Shares of the goal's words with memory established that are celebrated, in %. */
export const MEMORY_MILESTONES = [90, 95, 100] as const;
export type MemoryMilestone = (typeof MEMORY_MILESTONES)[number];

/**
 * The highest milestone `established` of `total` words reach, or 0. 100 only when every word
 * is established; an empty goal (all its words deleted) reaches nothing.
 */
export function milestoneOf(established: number, total: number): MemoryMilestone | 0 {
  if (total <= 0) return 0;
  if (established >= total) return 100;
  const reached = MEMORY_MILESTONES.filter((m) => m < 100 && established * 100 >= m * total);
  return reached.at(-1) ?? 0;
}

/**
 * An all-word goal's milestone (P4b): 90 and 95 as for any goal (the share memorized now);
 * 100, its completion, only when every word has met the criteria at least once (`once`) and
 * at least COMPLETION_HELD of them meet them now.
 */
export function allWordMilestoneOf(
  established: number,
  once: number,
  total: number,
): MemoryMilestone | 0 {
  if (total <= 0) return 0;
  if (once >= total && established >= COMPLETION_HELD * total - 1e-9) return 100;
  const reached = MEMORY_MILESTONES.filter((m) => m < 100 && established * 100 >= m * total);
  return reached.at(-1) ?? 0;
}

/** How many of the goal's words have met the memorization criteria at least once. */
export function countMemorizedOnce(db: Db, language: LearningLanguage, goal: GoalCards): number {
  const once = memorizedOnce(listAnswerStages(db, language), listStartedProgress(db, language));
  return goalCards(db, language, goal).filter((row) => once.has(row.card.id)).length;
}

/**
 * Checks the active goal's memory (when today's list is read): records a new milestone and,
 * when every word is established, completes the goal. A paused goal waits until it is resumed
 * (pausing is the learner saying "not now"). Returns the milestone recorded now, or null.
 */
export function checkGoalCompletion(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): MemoryMilestone | null {
  const goal = getGoal(db, language);
  if (goal?.status !== 'active') return null;
  const counts = countsForGoal(db, language, goal, now);
  // An all-word goal by its own definition; a goal saved before keeps its meaning (every word
  // memorized on the same day). Checked now, never dated back: no retroactive completion.
  const milestone = goal.allWords
    ? allWordMilestoneOf(counts.established, countMemorizedOnce(db, language, goal), counts.total)
    : milestoneOf(counts.established, counts.total);
  if (milestone === 0 || milestone <= goal.memoryMilestone) return null;
  raisePlanMilestone(db, goal.id, milestone, now);
  return milestone;
}

/** A milestone to celebrate: the highest reached and not yet celebrated, and the goal's words. */
export type Celebration = { planId: string; milestone: MemoryMilestone; words: number };

/** The milestone to celebrate now, or null. Skipped ones (a jump from 0 to 100) are not shown. */
export function getCelebration(db: Db, language: LearningLanguage): Celebration | null {
  const row = findUncelebratedPlan(db, language);
  if (!row) return null;
  const milestone = MEMORY_MILESTONES.find((m) => m === row.memoryMilestone);
  const goal = toGoal(db, row);
  if (!milestone || !goal) return null;
  return { planId: row.id, milestone, words: goalCards(db, language, goal).length };
}

/**
 * The last goal achieved: the day it was completed. Stored when it happened, so it stays even
 * if the words' memory weakens later.
 */
export function getLastAchievement(
  db: Db,
  language: LearningLanguage,
): { completedOn: DayKey } | null {
  const row = findLastCompletedPlan(db, language);
  return row?.endedAt ? { completedOn: toDayKey(row.endedAt) } : null;
}

/** After showing a celebration: it (and every lower milestone) is never shown again. */
export function markCelebrated(db: Db, celebration: Celebration) {
  markPlanCelebrated(db, celebration.planId, celebration.milestone);
}

/**
 * After an ordinary goal's deadline without completing it: keep going with the same words as
 * an adaptive goal (reviews first, new words as time allows, no new deadline). The original
 * deadline stays as its chosen day (milestone_on); the words and all progress stay. Needs the
 * learner's daily time. Throws (programming errors) when there is nothing to continue.
 */
export function continueGoal(
  db: Db,
  language: LearningLanguage,
  minutesPerDay: number,
  now: Date = new Date(),
) {
  const goal = getGoal(db, language);
  const deadline: DayKey | null = goal?.deadline ?? null;
  if (!goal || goal.adaptive || deadline === null || toDayKey(now) <= deadline) {
    throw new Error('Only an ordinary goal past its deadline can be continued');
  }
  saveGoal(
    db,
    language,
    {
      scopes: goal.scopes,
      words: goalCards(db, language, goal).map((row) => row.card.id),
      deadline: null,
      adaptive: true,
      milestoneOn: deadline,
      minutesPerDay,
      reminderTimes: goal.reminderTimes,
      finalCheck: false,
    },
    now,
  );
}
