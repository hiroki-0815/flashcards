// Study goals (core layer, Task 7B.1): one goal per learning language, e.g. "the station
// folder by Dec 18". Saved on the device in app_settings as JSON; a bad value reads as no goal.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { getFolder } from '@/features/library/folderService';
import { deleteSetting, readSetting, writeSetting } from '@/features/settings/settingsRepository';
import { NEW_CARDS_PER_DAY, startOfLocalDay } from '@/features/study/queue';
import {
  listCardsFirstStudiedSince,
  listCardsWithProgress,
} from '@/features/study/studyQueueRepository';
import { scopeFolders, type StudyScope } from '@/features/study/studyScope';
import { AppError } from '@/lib/errors';

import { fromDayKey, planGoal, toDayKey, type DayKey, type GoalCounts, type GoalPlan } from './goalPlan';

export type StudyGoal = {
  scope: StudyScope;
  /** The last day of the goal (included). */
  deadline: DayKey;
  /** The day the goal was set or last changed: the plan's first day. */
  startedOn: DayKey;
};

export type GoalProgress = {
  goal: StudyGoal;
  /** The folder's name for a folder goal; null for all cards or the Inbox. */
  folderName: string | null;
  counts: GoalCounts;
  plan: GoalPlan;
};

const keyFor = (language: LearningLanguage) => `study_goal_${language}`;

/** Review state 2 = Review (the long-term stage; same as "learned" on Today). */
const LEARNED_STATE = 2;

function parseGoal(text: string | null): StudyGoal | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as Partial<StudyGoal>;
    const scope = value.scope as StudyScope | undefined;
    const validScope =
      scope?.kind === 'library' ||
      (scope?.kind === 'folder' && (scope.folderId === null || typeof scope.folderId === 'string'));
    if (!validScope || !fromDayKey(value.deadline ?? '') || !fromDayKey(value.startedOn ?? '')) {
      return null;
    }
    return { scope: scope!, deadline: value.deadline!, startedOn: value.startedOn! };
  } catch {
    return null;
  }
}

export function getGoal(db: Db, language: LearningLanguage): StudyGoal | null {
  return parseGoal(readSetting(db, keyFor(language)));
}

/** Where a folder goal points, or null if that folder was deleted. */
function folderNameOf(db: Db, scope: StudyScope): string | null | undefined {
  if (scope.kind === 'library' || scope.folderId === null) return null;
  return getFolder(db, scope.folderId)?.name ?? undefined;
}

function countsFor(db: Db, language: LearningLanguage, scope: StudyScope, now: Date): GoalCounts {
  const rows = listCardsWithProgress(db, language, scopeFolders(db, scope));
  const firstToday = listCardsFirstStudiedSince(db, language, startOfLocalDay(now));
  return {
    total: rows.length,
    notStarted: rows.filter((row) => row.state === 0).length,
    startedToday: rows.filter((row) => firstToday.has(row.card.id)).length,
    learned: rows.filter((row) => row.state === LEARNED_STATE).length,
  };
}

/**
 * Sets (or replaces) the goal for a language; its plan starts today. Throws AppError: the
 * folder is gone (`folder/not-found`), the place has no cards (`goal/no-cards`), or the
 * deadline is before today (`goal/deadline-past`).
 */
export function saveGoal(
  db: Db,
  language: LearningLanguage,
  input: { scope: StudyScope; deadline: DayKey },
  now: Date = new Date(),
): StudyGoal {
  const today = toDayKey(now);
  if (!fromDayKey(input.deadline) || input.deadline < today) {
    throw new AppError('goal/deadline-past');
  }
  if (folderNameOf(db, input.scope) === undefined) throw new AppError('folder/not-found');
  if (countsFor(db, language, input.scope, now).total === 0) throw new AppError('goal/no-cards');
  const goal: StudyGoal = { scope: input.scope, deadline: input.deadline, startedOn: today };
  writeSetting(db, keyFor(language), JSON.stringify(goal));
  return goal;
}

/** Removes the goal; cards and their progress are untouched. */
export function removeGoal(db: Db, language: LearningLanguage) {
  deleteSetting(db, keyFor(language));
}

/** Today's progress against the goal, or null without a (usable) goal. */
export function getGoalProgress(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): GoalProgress | null {
  const goal = getGoal(db, language);
  if (!goal) return null;
  const folderName = folderNameOf(db, goal.scope);
  if (folderName === undefined) return null; // its folder was deleted: nothing to aim at
  const counts = countsFor(db, language, goal.scope, now);
  return { goal, folderName, counts, plan: planGoal(counts, goal.startedOn, goal.deadline, toDayKey(now)) };
}

/** How many new cards today may bring per language: the usual limit, or more if a goal needs it. */
export function newCardsPerDay(db: Db, language: LearningLanguage, now: Date = new Date()): number {
  const progress = getGoalProgress(db, language, now);
  return Math.max(NEW_CARDS_PER_DAY, progress?.plan.dailyNew ?? 0);
}

/** What a goal of `scope` until `deadline` would ask per day, for the form's preview. */
export function previewDailyNew(
  db: Db,
  language: LearningLanguage,
  input: { scope: StudyScope; deadline: DayKey },
  now: Date = new Date(),
): { total: number; dailyNew: number } {
  const today = toDayKey(now);
  const counts = countsFor(db, language, input.scope, now);
  const plan = planGoal(counts, today, input.deadline, today);
  return { total: counts.total, dailyNew: plan.dailyNew };
}
