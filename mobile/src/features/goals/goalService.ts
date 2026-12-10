// Study goals (core layer, Phase 7B): one current plan per learning language, e.g. "the
// station folder by Dec 18". Stored in study_plans / study_plan_targets. A goal never changes
// cards or their progress (FSRS); it only paces new cards and, later, reminders. A goal covers
// whole folders, or (C8) only some of their words, listed in study_plan_cards: a goal that fits
// the learner's time when the folders hold more than that.
import { DEFAULT_TARGET, TARGETS, type NewWordRule, type Target } from './memorization';
import { newId } from '@/db/ids';
import type { LearningLanguage, PlanScope, PlanStatus } from '@/db/schema';
import type { Db } from '@/db/types';
import { getFolder } from '@/features/library/folderService';
import { NEW_WORDS_PER_DAY } from '@/features/study/dailyPlan';
import { isMemoryEstablished } from '@/features/study/memory';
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
  daysBetween,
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
  /**
   * The last day of an ordinary goal (included). Null for an adaptive goal: it has no
   * deadline, so nothing tied to one (top-ups, the final check, ending) applies to it.
   */
  deadline: DayKey | null;
  /** The plan's first day: when it was set, changed or resumed. */
  startedOn: DayKey;
  minutesPerDay: number | null;
  reminderTimes: string[];
  finalCheck: boolean;
  /**
   * An adaptive goal (C9, "At my own pace"): reviews first, new words as room allows, no
   * deadline. Always has minutes a day.
   */
  adaptive: boolean;
  /**
   * An adaptive goal's step 1: the day the learner chose, which never moves. Null for an
   * ordinary goal, and for an adaptive one learned at its own pace from the start (no day).
   */
  milestoneOn: DayKey | null;
  /**
   * An adaptive goal's estimated day for starting every word (introduced, not remembered), or
   * null while none can be worked out. Always null for an ordinary goal.
   */
  estimatedFinish: DayKey | null;
  /**
   * How a deadline goal saved since P3 starts its new words: the rule its deadline check
   * simulated, run by Today through the same code (`todayNewWords`). Null for a deadline goal
   * saved before (its first-days spread, `planGoal`) and for an adaptive goal (own pace).
   */
  newWords: NewWordRule | null;
  /**
   * The day the plan's new words (and an adaptive goal's estimate) were last worked out: an
   * adaptive goal or one with `newWords`.
   */
  estimatedOn: DayKey | null;
  /** The estimate before its last move, to tell the learner on that day; else null. */
  finishMovedFrom: DayKey | null;
  /** New words for `estimatedOn` (in all, those started that day included): see `estimatedOn`. */
  newWordsToday: number | null;
  /** The highest memory milestone reached (0, 90 or 95; completionService). */
  memoryMilestone: number;
  /**
   * The share of the goal's words whose memory the plan aims to establish (90% unless the
   * learner chose 95% or 100%): what its deadline is judged on and its outlook shows.
   */
  coverageTarget: Target;
  /**
   * An all-word goal (P4b): complete when every word has met the memorization criteria at
   * least once and at least 95% meet them on the same day (its 100%). False for a goal saved
   * before 0021, which keeps its meaning (100% = every word on the same day) until edited.
   */
  allWords: boolean;
};

/** Whether the goal is adaptive (reviews first, new words as room allows, no deadline). */
export const isAdaptive = (goal: Pick<StudyGoal, 'adaptive'>) => goal.adaptive;

export type GoalInput = {
  scopes: StudyScope[];
  /**
   * Only these words (a journey's fixed set, or a C8 fewer-words goal), or null for every word
   * of the places.
   * Left out: a goal already covering some words keeps them while its places stay the same.
   */
  words?: string[] | null;
  /**
   * An ordinary goal's last day (required). For an adaptive goal: its estimated day for
   * starting every word, or null if none is known.
   */
  deadline: DayKey | null;
  /**
   * An adaptive goal ("At my own pace", or a journey with a chosen day): it needs minutes a
   * day. Left out: adaptive if `milestoneOn` is a day; with both left out, an adaptive goal
   * stays adaptive (and keeps its day) while its places stay the same.
   */
  adaptive?: boolean;
  /**
   * An adaptive goal's chosen day (step 1), or null: none (own pace, or an ordinary goal).
   * Left out: kept while the goal stays adaptive.
   */
  milestoneOn?: DayKey | null;
  minutesPerDay?: number | null;
  reminderTimes?: string[];
  finalCheck?: boolean;
  /** Left out: kept (90% for a new goal). */
  coverageTarget?: Target;
  /**
   * An all-word goal (see StudyGoal.allWords): the coach saves its goals as all-word goals.
   * Left out: kept (false for a new goal), so a goal saved before keeps its meaning.
   */
  allWords?: boolean;
  /**
   * A deadline goal's new-word rule: the one its deadline check simulated (`DeadlineCheck.
   * newWords`), so Today runs what was checked. Left out: kept while the deadline and places
   * stay the same, else none (the first-days spread of goals saved before P3).
   */
  newWords?: NewWordRule;
};

/**
 * Whether Today decides the goal's new words with the forecast's own rule (once a day, reviews
 * first): an adaptive goal (own pace) or a deadline goal saved with its checked rule.
 */
export const followsForecast = (goal: Pick<StudyGoal, 'adaptive' | 'newWords'>) =>
  goal.adaptive || goal.newWords !== null;

/** The goal's new-word rule for the forecast and Today, or null: the first-days spread. */
export const newWordRuleOf = (
  goal: Pick<StudyGoal, 'adaptive' | 'newWords'>,
): NewWordRule | null => (goal.adaptive ? { kind: 'ownPace' } : goal.newWords);

/** An all-word goal past its deadline, not complete: it keeps going (P4b). */
export const continuesPastDeadline = (
  goal: Pick<StudyGoal, 'allWords' | 'adaptive' | 'deadline'>,
  today: DayKey,
) => goal.allWords && !goal.adaptive && goal.deadline !== null && today > goal.deadline;

/**
 * The rule today's new words follow: the goal's own, or, for an all-word goal past its
 * deadline, its own pace at its daily time (null without one: see continuingDayPlan).
 */
export const ruleForToday = (
  goal: Pick<StudyGoal, 'allWords' | 'adaptive' | 'deadline' | 'newWords' | 'minutesPerDay'>,
  today: DayKey,
): NewWordRule | null =>
  continuesPastDeadline(goal, today)
    ? goal.minutesPerDay === null
      ? null
      : { kind: 'ownPace' }
    : newWordRuleOf(goal);

/** A saved rule as read back; anything else (edited by hand) reads as none. */
function ruleOrNull(value: unknown): NewWordRule | null {
  if (typeof value !== 'object' || value === null) return null;
  const rule = value as { kind?: unknown; lastNewDay?: unknown };
  if (rule.kind === 'ownPace') return { kind: 'ownPace' };
  if (rule.kind === 'by' && typeof rule.lastNewDay === 'string' && fromDayKey(rule.lastNewDay)) {
    return { kind: 'by', lastNewDay: rule.lastNewDay };
  }
  return null;
}

/** The target as saved (a whole percent), and back; anything else (edited by hand) reads 90%. */
const toPercent = (target: Target) => Math.round(target * 100);
const fromPercent = (percent: number): Target =>
  TARGETS.find((target) => toPercent(target) === percent) ?? DEFAULT_TARGET;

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

const dayOrNull = (value: string | null): DayKey | null =>
  value && fromDayKey(value) ? value : null;

/** A plan row as a goal (also a finished one, for its words), or null when damaged. */
export function toGoal(db: Db, row: PlanRow): StudyGoal | null {
  // Days were checked when saved; a damaged row (e.g. edited by hand) reads as no goal.
  if (!fromDayKey(row.startedOn)) return null;
  const deadline = dayOrNull(row.deadline);
  // Adaptive: marked, with minutes a day (else, damaged, an ordinary goal if it can be). Its
  // chosen day is optional: none for a goal learned at its own pace from the start.
  const adaptive = row.adaptive && row.minutesPerDay !== null;
  const milestoneOn = adaptive ? dayOrNull(row.milestoneOn) : null;
  if (!adaptive && !deadline) return null;
  const newWords = adaptive ? null : ruleOrNull(row.newWordRule);
  const daily = adaptive || newWords !== null;
  return {
    id: row.id,
    status: row.status as StudyGoal['status'],
    scopes: listPlanTargets(db, row.id).map(toScope),
    words: scopeOf(row) === 'words' ? listPlanCardIds(db, row.id) : null,
    deadline: adaptive ? null : deadline,
    startedOn: row.startedOn,
    minutesPerDay: row.minutesPerDay,
    reminderTimes: row.reminderTimes,
    finalCheck: row.finalCheck,
    adaptive,
    milestoneOn,
    // Journeys saved before keep their finish as the estimate.
    estimatedFinish: adaptive ? deadline : null,
    newWords,
    estimatedOn: daily ? dayOrNull(row.estimatedOn) : null,
    finishMovedFrom: adaptive ? dayOrNull(row.finishMovedFrom) : null,
    newWordsToday:
      daily && row.newWordsToday !== null && row.newWordsToday >= 0 ? row.newWordsToday : null,
    memoryMilestone: row.memoryMilestone,
    coverageTarget: fromPercent(row.coverageTarget),
    allWords: row.allWords,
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
    established: rows.filter((row) => isMemoryEstablished(row, now)).length,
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
  if (input.scopes.length === 0) throw new AppError('goal/no-cards');
  if (input.scopes.some((scope) => placeOf(db, scope).missing)) {
    throw new AppError('folder/not-found');
  }
  if (countsFor(db, language, input.scopes, now).total === 0) throw new AppError('goal/no-cards');
  const current = findCurrentPlan(db, language);
  const currentGoal = current ? toGoal(db, current) : null;
  const words = wordsToSave(db, language, input, currentGoal);
  if (words && words.length === 0) throw new AppError('goal/no-cards');
  const { adaptive, milestoneOn } = paceToSave(input, currentGoal);
  // Programming errors, not learner input: the form only offers valid values.
  const minutes = input.minutesPerDay ?? null;
  if (minutes !== null && (!Number.isInteger(minutes) || minutes <= 0)) {
    throw new Error(`Invalid minutes per day: ${minutes}`);
  }
  if (adaptive) {
    if (minutes === null) throw new Error('An adaptive goal needs minutes a day');
    if (input.deadline !== null && !fromDayKey(input.deadline)) {
      throw new Error(`Invalid estimate ${input.deadline}`);
    }
  } else if (input.deadline === null || !fromDayKey(input.deadline) || input.deadline < today) {
    // An ordinary goal needs a real deadline, today or later.
    throw new AppError('goal/deadline-past');
  }
  const newWords = ruleToSave(input, currentGoal, adaptive, today);
  const coverageTarget = input.coverageTarget ?? currentGoal?.coverageTarget ?? DEFAULT_TARGET;
  if (!TARGETS.includes(coverageTarget)) throw new Error(`Invalid target ${coverageTarget}`);
  const reminderTimes = [...new Set(input.reminderTimes ?? [])].sort();
  if (reminderTimes.some((time) => !TIME.test(time))) {
    throw new Error(`Invalid reminder time in ${reminderTimes.join(', ')}`);
  }

  const fields = {
    status: 'active' as const,
    scope: (words ? 'words' : 'folders') as PlanScope,
    // An adaptive goal kept through an edit (e.g. new minutes) keeps its estimate: the form's
    // date is not one (it is worked out again anyway).
    deadline:
      adaptive && input.adaptive === undefined && input.milestoneOn === undefined
        ? (currentGoal?.estimatedFinish ?? null)
        : input.deadline,
    startedOn: today,
    minutesPerDay: minutes,
    reminderTimes,
    finalCheck: input.finalCheck ?? false,
    adaptive,
    milestoneOn,
    // An adaptive goal's day is worked out again (today's new words, the estimate) the next
    // time today's list is read: a change is an explicit new start. Nothing has moved yet.
    estimatedOn: null,
    finishMovedFrom: null,
    newWordsToday: null,
    coverageTarget: toPercent(coverageTarget),
    newWordRule: newWords,
    allWords: input.allWords ?? currentGoal?.allWords ?? false,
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
    toGoal(db, findCurrentPlan(db, language)!) ?? {
      ...fields,
      id,
      scopes: input.scopes,
      words,
      deadline: adaptive ? null : input.deadline,
      estimatedFinish: adaptive ? input.deadline : null,
      memoryMilestone: currentGoal?.memoryMilestone ?? 0,
      coverageTarget,
      newWords,
    }
  );
}

/**
 * Whether a saved goal stays adaptive when the form saves it with `scopes`: it does while its
 * places stay the same (other places make an ordinary goal with a deadline).
 */
export function staysAdaptive(current: StudyGoal | null, scopes: StudyScope[]): boolean {
  return !!current?.adaptive && sameScopes(current.scopes, scopes);
}

/**
 * Whether a goal being saved is adaptive, and its chosen day (see GoalInput). A given day
 * must be a real one, and only an adaptive goal has one.
 */
function paceToSave(
  input: GoalInput,
  current: StudyGoal | null,
): { adaptive: boolean; milestoneOn: DayKey | null } {
  const stays = staysAdaptive(current, input.scopes);
  const milestoneOn =
    input.milestoneOn !== undefined ? input.milestoneOn : stays ? current!.milestoneOn : null;
  const adaptive =
    input.adaptive ?? (input.milestoneOn !== undefined ? input.milestoneOn !== null : stays);
  // Programming errors, not learner input: the coach only offers a plan it worked out.
  if (milestoneOn !== null && !fromDayKey(milestoneOn)) {
    throw new Error(`Invalid milestone ${milestoneOn}`);
  }
  if (!adaptive && milestoneOn !== null) throw new Error('Only an adaptive goal has a milestone');
  return { adaptive, milestoneOn };
}

/**
 * A deadline goal's new-word rule as saved (see GoalInput.newWords). Only a deadline goal has
 * one, and a spread ends on a real day from today to the deadline.
 */
function ruleToSave(
  input: GoalInput,
  current: StudyGoal | null,
  adaptive: boolean,
  today: DayKey,
): NewWordRule | null {
  // Programming errors, not learner input: the coach only saves a rule its check chose.
  if (adaptive) {
    if (input.newWords) throw new Error('An adaptive goal has no deadline rule');
    return null;
  }
  if (input.newWords === undefined) {
    const same =
      current !== null &&
      !current.adaptive &&
      current.deadline === input.deadline &&
      sameScopes(current.scopes, input.scopes);
    return same ? current.newWords : null;
  }
  const rule = input.newWords;
  if (rule.kind === 'by') {
    const day = rule.lastNewDay;
    if (!fromDayKey(day) || day < today || (input.deadline !== null && day > input.deadline)) {
      throw new Error(`Invalid last day for new words ${day}`);
    }
  }
  return rule;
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

/**
 * Ends the goal (kept as history): "ended" after an ordinary goal's deadline, else
 * "cancelled" (an adaptive goal has no deadline: the learner ends it). Cards and progress stay.
 */
export function endGoal(db: Db, language: LearningLanguage, now: Date = new Date()) {
  const current = findCurrentPlan(db, language);
  if (!current) return;
  const goal = toGoal(db, current);
  const status = goal?.deadline && toDayKey(now) > goal.deadline ? 'ended' : 'cancelled';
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
    plan:
      goal.deadline === null
        ? adaptiveDayPlan(goal, counts, toDayKey(now))
        : continuesPastDeadline(goal, toDayKey(now))
          ? continuingDayPlan(goal, counts, toDayKey(now))
          : goal.newWords !== null
            ? ruleDayPlan(goal, goal.deadline, counts, toDayKey(now))
            : planGoal(counts, goal.startedOn, goal.deadline, toDayKey(now)),
    wordsInPlaces: goal.words ? countsFor(db, language, goal.scopes, now).total : counts.total,
  };
}

/**
 * An adaptive goal's day: today's new words as allocated (0 until worked out for today; see
 * adaptiveService), never "behind" or "ended" (it has no deadline), "all-started" once every
 * word is introduced (reviews go on, as for every word).
 */
function adaptiveDayPlan(goal: StudyGoal, counts: GoalCounts, today: DayKey): GoalPlan {
  return {
    daysLeft: null,
    dailyNew: goal.estimatedOn === today ? (goal.newWordsToday ?? 0) : 0,
    doneToday: counts.startedToday,
    status: counts.notStarted === 0 ? 'all-started' : 'on-track',
  };
}

/**
 * An all-word goal past its deadline (P4b): not ended. Its words keep coming first: new ones at
 * its own pace within its daily time (worked out once a day, as an adaptive goal's), or the
 * usual number a day from its words when it has no daily time.
 */
function continuingDayPlan(goal: StudyGoal, counts: GoalCounts, today: DayKey): GoalPlan {
  const dailyNew =
    goal.minutesPerDay === null
      ? NEW_WORDS_PER_DAY
      : goal.estimatedOn === today
        ? (goal.newWordsToday ?? 0)
        : 0;
  return { daysLeft: 0, dailyNew, doneToday: counts.startedToday, status: 'past-deadline' };
}

/**
 * Whether a goal with a deadline met it: 'met' when completed on or before the deadline,
 * 'missed' when the deadline passed first, else 'ahead' (still to come). The deadline is kept
 * as chosen, so this is told the same way later (P4b).
 */
export function deadlineResult(
  goal: Pick<StudyGoal, 'deadline' | 'adaptive'>,
  completedOn: DayKey | null,
  today: DayKey,
): 'met' | 'missed' | 'ahead' | null {
  if (goal.adaptive || goal.deadline === null) return null;
  if (completedOn !== null) return completedOn <= goal.deadline ? 'met' : 'missed';
  return today > goal.deadline ? 'missed' : 'ahead';
}

/**
 * A deadline goal with its checked rule: today's new words as decided once a day by the
 * forecast's rule (0 until worked out for today; see refreshGoalDay), ended after its deadline.
 * Never "behind": the rule already spreads what is left over the days left.
 */
function ruleDayPlan(
  goal: StudyGoal,
  deadline: DayKey,
  counts: GoalCounts,
  today: DayKey,
): GoalPlan {
  const daysLeft = Math.max(0, daysBetween(today, deadline) + 1);
  const doneToday = counts.startedToday;
  if (daysLeft === 0) return { daysLeft, dailyNew: 0, doneToday, status: 'ended' };
  return {
    daysLeft,
    dailyNew: goal.estimatedOn === today ? (goal.newWordsToday ?? 0) : 0,
    doneToday,
    status: counts.notStarted === 0 ? 'all-started' : 'on-track',
  };
}

/**
 * The goal as the learner edits it next (P3): a journey (an adaptive goal with a chosen day)
 * becomes a deadline goal keeping its day while that is still ahead, else a flexible goal (no
 * deadline). Its words stay (saving with the same places keeps them) and so does all progress
 * (a goal never changes cards or answers). Other goals keep their own deadline or none.
 */
export function deadlineOnEdit(goal: StudyGoal, today: DayKey): DayKey | null {
  if (!goal.adaptive) return goal.deadline;
  return goal.milestoneOn !== null && goal.milestoneOn >= today ? goal.milestoneOn : null;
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
