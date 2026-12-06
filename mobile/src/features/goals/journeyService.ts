// Learning journeys (C9): keep every word the learner wanted, at their daily time. When a goal
// does not fit by the chosen day, the journey's first step is that day (the words the plan
// starts by then) and its finish is the earliest day every word fits; the whole engine (today's
// list, top-ups, final check, reminders) runs on that finish. The finish is estimated again
// at most once a day, before studying, and moves with real progress (earlier or later); the
// chosen day, the words and all progress never change. Nothing here promises memorization:
// "started" words are introduced, "learned" words have reached long-term review.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { startOfLocalDay } from '@/features/study/queue';
import { listCardsFirstStudiedSince } from '@/features/study/studyQueueRepository';
import type { StudyScope } from '@/features/study/studyScope';

import { addDays, fromDayKey, toDayKey, type DayKey } from './goalPlan';
import { listAnswersSince, updatePlan } from './goalRepository';
import { cardsOf, countsForGoal, getGoal, goalCards, type StudyGoal } from './goalService';
import { finishMoves, wordsStartedBy } from './journey';
import { checkGoal, forecastGoal, previewGoal, type GoalPreview } from './workloadService';

/** A journey the coach offers: every word, the learner's minutes, two steps. */
export type Journey = {
  /** Every word of the places now: the journey's fixed set. */
  words: string[];
  /** Step 1: the learner's day, and about how many words are started by then. */
  milestoneOn: DayKey;
  milestoneWords: number;
  /** Step 2: the estimated finish (the saved goal's deadline). */
  finishOn: DayKey;
  /** The plan to the finish (it fits the minutes). */
  preview: GoalPreview;
};

/**
 * A two-step journey for a goal that does not fit by `milestoneOn` at `minutesPerDay`, or
 * null: it already fits, there is no limit, no words, or no finish fits within a year.
 */
export function planJourney(
  db: Db,
  language: LearningLanguage,
  goal: { scopes: StudyScope[]; milestoneOn: DayKey; minutesPerDay: number | null },
  now: Date = new Date(),
): Journey | null {
  const { minutesPerDay, milestoneOn } = goal;
  if (minutesPerDay === null) return null;
  const words = cardsOf(db, language, goal.scopes).map((row) => row.card.id);
  if (words.length === 0) return null;
  const shape = { scopes: goal.scopes, words, minutesPerDay };
  const check = checkGoal(db, language, { ...shape, deadline: milestoneOn }, now);
  if (check.fits || check.earliestDeadline === null) return null;
  const finishOn = check.earliestDeadline;
  const preview = previewGoal(db, language, { ...shape, deadline: finishOn }, now);
  const counts = countsForGoal(db, language, shape, now);
  return {
    words,
    milestoneOn,
    milestoneWords: wordsStartedBy(preview.days, milestoneOn, counts.total - counts.notStarted),
    finishOn,
    preview,
  };
}

/** A move of the estimated finish, for the supportive message. */
export type FinishMove = { from: DayKey; to: DayKey };

/**
 * Estimates the active journey's finish again (at most once a day, and only before anything
 * was studied that day, so today's list never changes mid-session): the earliest day every
 * remaining word fits the learner's minutes, never before the chosen day. Moves it when it is
 * at least 2 days off, earlier or later; the chosen day, the words, the minutes and all
 * progress stay. Returns the move, or null.
 */
export function adjustJourney(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): FinishMove | null {
  const goal = getGoal(db, language);
  if (goal?.status !== 'active' || !goal.milestoneOn || goal.minutesPerDay === null) return null;
  const today = toDayKey(now);
  if (goal.estimatedOn === today) return null;
  const mark = (patch: object = {}) =>
    updatePlan(db, goal.id, { estimatedOn: today, ...patch, updatedAt: now });
  if (listAnswersSince(db, language, startOfLocalDay(now)).length > 0) {
    mark(); // studied today already: tomorrow
    return null;
  }
  const from = goal.milestoneOn > today ? goal.milestoneOn : today;
  const check = checkGoal(
    db,
    language,
    { scopes: goal.scopes, words: goal.words, deadline: from, minutesPerDay: goal.minutesPerDay },
    now,
  );
  const next = check.fits ? from : check.earliestDeadline;
  if (next === null || !finishMoves(goal.deadline, next)) {
    mark();
    return null;
  }
  // Like saving: the plan starts again today towards the new finish.
  mark({ deadline: next, startedOn: today, finishMovedFrom: goal.deadline });
  return { from: goal.deadline, to: next };
}

/** A journey's steps and memory progress, for the goal details. */
export type JourneyProgress = {
  milestoneOn: DayKey;
  finishOn: DayKey;
  /** Words in the journey (deleted words drop out). */
  total: number;
  /** Introduced (studied at least once). */
  started: number;
  /** Reached long-term review. */
  learned: number;
  /**
   * Step 1: before the chosen day, about how many words the plan starts by then (from the
   * same forecast as the finish); after it, how many were really started by then.
   */
  milestone: { passed: boolean; words: number };
  /** The finish moved today: from when (shown once, on that day). */
  movedFrom: DayKey | null;
};

export function getJourneyProgress(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): JourneyProgress | null {
  const goal = getGoal(db, language);
  if (!goal?.milestoneOn) return null;
  const today = toDayKey(now);
  const counts = countsForGoal(db, language, goal, now);
  const started = counts.total - counts.notStarted;
  const passed = today > goal.milestoneOn;
  return {
    milestoneOn: goal.milestoneOn,
    finishOn: goal.deadline,
    total: counts.total,
    started,
    learned: counts.learned,
    milestone: {
      passed,
      words: passed
        ? startedByEndOf(db, language, goal, started, goal.milestoneOn)
        : wordsStartedBy(forecastGoal(db, language, goal, now).days, goal.milestoneOn, started),
    },
    movedFrom: goal.finishMovedFrom && goal.startedOn === today ? goal.finishMovedFrom : null,
  };
}

/** Of the goal's words started now, those first studied by the end of `day`. */
function startedByEndOf(
  db: Db,
  language: LearningLanguage,
  goal: StudyGoal,
  started: number,
  day: DayKey,
): number {
  const ids = new Set(goalCards(db, language, goal).map((row) => row.card.id));
  const later = listCardsFirstStudiedSince(db, language, fromDayKey(addDays(day, 1))!);
  return started - [...later].filter((id) => ids.has(id)).length;
}
