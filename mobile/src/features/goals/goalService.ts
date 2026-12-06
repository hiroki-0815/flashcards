// Study goals (core layer, Phase 7B): one current plan per learning language, e.g. "the
// station folder by Dec 18". Stored in study_plans / study_plan_targets. A goal never changes
// cards or their progress (FSRS); it only paces new cards and, later, reminders. A goal covers
// whole folders, or (C8) only some of their words, listed in study_plan_cards: a goal that fits
// the learner's time when the folders hold more than that.
import { newId } from '@/db/ids';
import type { LearningLanguage, PlanScope, PlanStatus } from '@/db/schema';
import type { Db } from '@/db/types';
import { getFolder } from '@/features/library/folderService';
import { NEW_WORDS_PER_DAY } from '@/features/study/dailyPlan';
import { startOfLocalDay } from '@/features/study/queue';
import {
  listCardsFirstStudiedSince,
  listCardsWithProgress,
  listCardsWithProgressByIds,
  type CardWithProgress,
} from '@/features/study/studyQueueRepository';
import { scopeFolders, type StudyScope } from '@/features/study/studyScope';
import { AppError } from '@/lib/errors';

import {
  fromDayKey,
  planGoal,
  toDayKey,
  type DayKey,
  type GoalCounts,
  type GoalPlan,
} from './goalPlan';
import {
  findCurrentPlan,
  insertPlan,
  listPlanCardIds,
  listPlanTargets,
  replacePlanCards,
  replacePlanTargets,
  updatePlan,
  type PlanRow,
  type PlanTargetRow,
} from './goalRepository';

export type StudyGoal = {
  id: string;
  status: Extract<PlanStatus, 'active' | 'paused'>;
  /** What the goal covers (one or more places; overlapping cards count once). */
  scopes: StudyScope[];
  /**
   * Only these words of the places (a goal with fewer words), or null: every word of them.
   * A listed word stays in the goal wherever it moves; a deleted one drops out.
   */
  words: string[] | null;
  /** The last day of the goal (included). */
  deadline: DayKey;
  /** The plan's first day: when it was set, changed or resumed. */
  startedOn: DayKey;
  minutesPerDay: number | null;
  reminderTimes: string[];
  finalCheck: boolean;
  /**
   * A learning journey (C9): the day the learner chose, which never moves; `deadline` is then
   * the app's estimated finish for every word (see journeyService). Null: an ordinary goal.
   */
  milestoneOn: DayKey | null;
  /** The day the finish was last estimated (journeys). */
  estimatedOn: DayKey | null;
  /** The finish before its last move, to tell the learner on the day it moved; else null. */
  finishMovedFrom: DayKey | null;
};

export type GoalInput = {
  scopes: StudyScope[];
  /**
   * Only these words (a journey's fixed set, or a C8 fewer-words goal), or null for every word
   * of the places.
   * Left out: a goal already covering some words keeps them while its places stay the same.
   */
  words?: string[] | null;
  deadline: DayKey;
  /**
   * A journey's chosen day (deadline: the estimated finish), or null for an ordinary goal.
   * Left out: a journey keeps it while its places stay the same and it is not after the deadline.
   */
  milestoneOn?: DayKey | null;
  minutesPerDay?: number | null;
  reminderTimes?: string[];
  finalCheck?: boolean;
};

/** A place of the goal with its folder's name (null for all cards / the Inbox, or if deleted). */
export type GoalPlace = { scope: StudyScope; folderName: string | null; missing: boolean };

export type GoalProgress = {
  goal: StudyGoal;
  places: GoalPlace[];
  /** Every place's folder was deleted: nothing left to aim at (the learner can end it). */
  placesGone: boolean;
  counts: GoalCounts;
  plan: GoalPlan;
  /** Words in the goal's places now ("40 of 100 words": the 100). Equals counts.total for a whole-folder goal. */
  wordsInPlaces: number;
};

/** A goal's shape, saved or not: its places and, for a smaller goal, its words. */
export type GoalCards = { scopes: StudyScope[]; words?: string[] | null };

/** Review state 2 = Review (the long-term stage; same as "learned" on Today). */
const LEARNED_STATE = 2;

const toScope = (target: PlanTargetRow): StudyScope =>
  target.kind === 'library'
    ? { kind: 'library' }
    : { kind: 'folder', folderId: target.kind === 'inbox' ? null : target.folderId };

const toTarget = (planId: string, scope: StudyScope, now: Date) => ({
  id: newId(),
  planId,
  kind:
    scope.kind === 'library'
      ? ('library' as const)
      : scope.folderId === null
        ? ('inbox' as const)
        : ('folder' as const),
  folderId: scope.kind === 'folder' ? scope.folderId : null,
  createdAt: now,
  updatedAt: now,
});

/** The database has no CHECK on `scope`: anything but 'words' (e.g. edited by hand) is a whole-folder goal. */
const scopeOf = (row: PlanRow): PlanScope => (row.scope === 'words' ? 'words' : 'folders');

function toGoal(db: Db, row: PlanRow): StudyGoal | null {
  // Days were checked when saved; a damaged row (e.g. edited by hand) reads as no goal.
  if (!fromDayKey(row.deadline) || !fromDayKey(row.startedOn)) return null;
  return {
    id: row.id,
    status: row.status as StudyGoal['status'],
    scopes: listPlanTargets(db, row.id).map(toScope),
    words: scopeOf(row) === 'words' ? listPlanCardIds(db, row.id) : null,
    deadline: row.deadline,
    startedOn: row.startedOn,
    minutesPerDay: row.minutesPerDay,
    reminderTimes: row.reminderTimes,
    finalCheck: row.finalCheck,
    // Damaged days (edited by hand) read as an ordinary goal.
    milestoneOn: row.milestoneOn && fromDayKey(row.milestoneOn) ? row.milestoneOn : null,
    estimatedOn: row.estimatedOn && fromDayKey(row.estimatedOn) ? row.estimatedOn : null,
    finishMovedFrom:
      row.finishMovedFrom && fromDayKey(row.finishMovedFrom) ? row.finishMovedFrom : null,
  };
}

/** The language's current goal (active or paused), or null. */
export function getGoal(db: Db, language: LearningLanguage): StudyGoal | null {
  const row = findCurrentPlan(db, language);
  return row ? toGoal(db, row) : null;
}

function placeOf(db: Db, scope: StudyScope): GoalPlace {
  if (scope.kind === 'library' || scope.folderId === null) {
    return { scope, folderName: null, missing: false };
  }
  const folder = getFolder(db, scope.folderId);
  return { scope, folderName: folder?.name ?? null, missing: !folder };
}

/** The cards of all places, each once (a deleted folder has none). */
export function cardsOf(
  db: Db,
  language: LearningLanguage,
  scopes: StudyScope[],
): CardWithProgress[] {
  const byId = new Map<string, CardWithProgress>();
  for (const scope of scopes) {
    for (const row of listCardsWithProgress(db, language, scopeFolders(db, scope))) {
      byId.set(row.card.id, row);
    }
  }
  return [...byId.values()];
}

/**
 * A goal's words with progress: the listed words (active cards of the language) for a smaller
 * goal, else every card of its places. Every reader of a goal's words goes through here.
 */
export function goalCards(db: Db, language: LearningLanguage, goal: GoalCards): CardWithProgress[] {
  return goal.words
    ? listCardsWithProgressByIds(db, language, goal.words)
    : cardsOf(db, language, goal.scopes);
}

export function countsFor(
  db: Db,
  language: LearningLanguage,
  scopes: StudyScope[],
  now: Date,
): GoalCounts {
  return countsOfRows(db, language, cardsOf(db, language, scopes), now);
}

/** The counts of a goal's words (see goalCards). */
export function countsForGoal(
  db: Db,
  language: LearningLanguage,
  goal: GoalCards,
  now: Date,
): GoalCounts {
  return countsOfRows(db, language, goalCards(db, language, goal), now);
}

function countsOfRows(
  db: Db,
  language: LearningLanguage,
  rows: CardWithProgress[],
  now: Date,
): GoalCounts {
  const firstToday = listCardsFirstStudiedSince(db, language, startOfLocalDay(now));
  return {
    total: rows.length,
    notStarted: rows.filter((row) => row.state === 0).length,
    startedToday: rows.filter((row) => firstToday.has(row.card.id)).length,
    learned: rows.filter((row) => row.state === LEARNED_STATE).length,
  };
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Sets the goal, or changes the current one; its plan starts again today, active. Throws
 * AppError: a folder is gone (`folder/not-found`), the places have no cards (`goal/no-cards`),
 * or the deadline is before today or not a day (`goal/deadline-past`).
 */
export function saveGoal(
  db: Db,
  language: LearningLanguage,
  input: GoalInput,
  now: Date = new Date(),
): StudyGoal {
  const today = toDayKey(now);
  if (!fromDayKey(input.deadline) || input.deadline < today) {
    throw new AppError('goal/deadline-past');
  }
  if (input.scopes.length === 0) throw new AppError('goal/no-cards');
  if (input.scopes.some((scope) => placeOf(db, scope).missing)) {
    throw new AppError('folder/not-found');
  }
  if (countsFor(db, language, input.scopes, now).total === 0) throw new AppError('goal/no-cards');
  const current = findCurrentPlan(db, language);
  const currentGoal = current ? toGoal(db, current) : null;
  const words = wordsToSave(db, language, input, currentGoal);
  if (words && words.length === 0) throw new AppError('goal/no-cards');
  const milestoneOn = milestoneToSave(input, currentGoal);
  // Programming errors, not learner input: the form only offers valid values.
  const minutes = input.minutesPerDay ?? null;
  if (minutes !== null && (!Number.isInteger(minutes) || minutes <= 0)) {
    throw new Error(`Invalid minutes per day: ${minutes}`);
  }
  const reminderTimes = [...new Set(input.reminderTimes ?? [])].sort();
  if (reminderTimes.some((time) => !TIME.test(time))) {
    throw new Error(`Invalid reminder time in ${reminderTimes.join(', ')}`);
  }

  const fields = {
    status: 'active' as const,
    scope: (words ? 'words' : 'folders') as PlanScope,
    deadline: input.deadline,
    startedOn: today,
    minutesPerDay: minutes,
    reminderTimes,
    finalCheck: input.finalCheck ?? false,
    milestoneOn,
    // A journey saved now was estimated now; nothing has moved yet.
    estimatedOn: milestoneOn ? today : null,
    finishMovedFrom: null,
    updatedAt: now,
  };
  const id = db.transaction((tx) => {
    const current = findCurrentPlan(tx, language);
    const planId = current?.id ?? newId();
    if (current) updatePlan(tx, planId, fields);
    else insertPlan(tx, { id: planId, language, ...fields, createdAt: now });
    replacePlanTargets(
      tx,
      planId,
      input.scopes.map((scope) => toTarget(planId, scope, now)),
    );
    replacePlanCards(
      tx,
      planId,
      (words ?? []).map((cardId) => ({
        id: newId(),
        planId,
        cardId,
        createdAt: now,
        updatedAt: now,
      })),
    );
    return planId;
  });
  return (
    toGoal(db, findCurrentPlan(db, language)!) ?? { ...fields, id, scopes: input.scopes, words }
  );
}

/**
 * A journey's chosen day for a goal being saved, or null. Given, it must be a real day, not
 * after the deadline (the finish); left out, a journey keeps it while its places stay the same.
 */
function milestoneToSave(input: GoalInput, current: StudyGoal | null): DayKey | null {
  if (input.milestoneOn !== undefined) {
    if (input.milestoneOn === null) return null;
    // Programming errors, not learner input: the coach only offers a journey it worked out.
    if (!fromDayKey(input.milestoneOn) || input.milestoneOn > input.deadline) {
      throw new Error(`Invalid milestone ${input.milestoneOn} for deadline ${input.deadline}`);
    }
    return input.milestoneOn;
  }
  const kept = current?.milestoneOn;
  return kept && sameScopes(current.scopes, input.scopes) && kept <= input.deadline ? kept : null;
}

const sameScopes = (a: StudyScope[], b: StudyScope[]) => {
  const key = (s: StudyScope) => (s.kind === 'library' ? 'library' : `folder:${s.folderId}`);
  const keysA = new Set(a.map(key));
  const keysB = new Set(b.map(key));
  return keysA.size === keysB.size && [...keysA].every((k) => keysB.has(k));
};

/**
 * The words a goal being saved covers, or null for whole folders. Given words are kept only if
 * they are active cards of the language (each once); left out, a smaller goal keeps its words
 * while its places stay the same (e.g. only the deadline changed).
 */
function wordsToSave(
  db: Db,
  language: LearningLanguage,
  input: GoalInput,
  current: StudyGoal | null,
): string[] | null {
  const given =
    input.words !== undefined
      ? input.words
      : current?.words && sameScopes(current.scopes, input.scopes)
        ? current.words
        : null;
  if (!given) return null;
  return listCardsWithProgressByIds(db, language, given).map((row) => row.card.id);
}

/** Pauses the goal: no daily target or reminders; FSRS reviews go on as usual. */
export function pauseGoal(db: Db, language: LearningLanguage, now: Date = new Date()) {
  const current = findCurrentPlan(db, language);
  if (current?.status === 'active')
    updatePlan(db, current.id, { status: 'paused', updatedAt: now });
}

/** Resumes a paused goal: what is left is spread over the days remaining, from today. */
export function resumeGoal(db: Db, language: LearningLanguage, now: Date = new Date()) {
  const current = findCurrentPlan(db, language);
  if (current?.status === 'paused') {
    updatePlan(db, current.id, { status: 'active', startedOn: toDayKey(now), updatedAt: now });
  }
}

/** Ends the goal (kept as history): "ended" after its deadline, "cancelled" before. Cards and progress stay. */
export function endGoal(db: Db, language: LearningLanguage, now: Date = new Date()) {
  const current = findCurrentPlan(db, language);
  if (!current) return;
  const status = toDayKey(now) > current.deadline ? 'ended' : 'cancelled';
  updatePlan(db, current.id, { status, endedAt: now, updatedAt: now });
}

/** Today's progress against the goal, or null without one. */
export function getGoalProgress(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): GoalProgress | null {
  const goal = getGoal(db, language);
  if (!goal) return null;
  const places = goal.scopes.map((scope) => placeOf(db, scope));
  const counts = countsForGoal(db, language, goal, now);
  return {
    goal,
    places,
    // Nothing left to aim at: every folder deleted, or every listed word.
    placesGone: goal.words ? counts.total === 0 : places.every((place) => place.missing),
    counts,
    plan: planGoal(counts, goal.startedOn, goal.deadline, toDayKey(now)),
    wordsInPlaces: goal.words ? countsFor(db, language, goal.scopes, now).total : counts.total,
  };
}

/**
 * Whether an active goal shapes today's study: active (not paused), its deadline not passed,
 * and at least one of its places still there.
 */
export function goalShapesToday(progress: GoalProgress | null): progress is GoalProgress {
  return (
    progress !== null &&
    progress.goal.status === 'active' &&
    progress.plan.status !== 'ended' &&
    !progress.placesGone
  );
}

/**
 * How many new words today brings per language (unified study): an active goal's daily
 * share, else the usual NEW_WORDS_PER_DAY. Today's list and folder sessions share it.
 */
export function newCardsPerDay(db: Db, language: LearningLanguage, now: Date = new Date()): number {
  const progress = getGoalProgress(db, language, now);
  return goalShapesToday(progress) ? progress.plan.dailyNew : NEW_WORDS_PER_DAY;
}

/** What a goal would ask per day, for the form's preview (saves nothing). */
export function previewDailyNew(
  db: Db,
  language: LearningLanguage,
  input: GoalCards & { deadline: DayKey },
  now: Date = new Date(),
): { total: number; dailyNew: number } {
  const today = toDayKey(now);
  const counts = countsForGoal(db, language, input, now);
  const plan = planGoal(counts, today, input.deadline, today);
  return { total: counts.total, dailyNew: plan.dailyNew };
}
