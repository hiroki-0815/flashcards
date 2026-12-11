// Today's study list from the database (unified study, U1). The rules are in dailyPlan.ts;
// this reads the cards, today's answers, the goal and the learner's pace. Saves nothing.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import type { Card } from '@/features/cards/cardRepository';
import { listAnswersSince } from '@/features/goals/goalRepository';
import { dueCardAnswers, fitInOrder } from '@/features/goals/adaptivePlan';
import {
  getGoalProgress,
  goalCards,
  goalShapesToday,
  followsForecast,
} from '@/features/goals/goalService';
import { checkGoalCompletion } from '@/features/goals/completionService';
import { refreshAdaptiveDay } from '@/features/goals/journeyService';
import { getTopUpCardIds } from '@/features/goals/topUpService';
import { learnerPace } from '@/features/goals/workloadService';
import { getDesiredRetention } from '@/features/settings/settingsService';

import { extraPractice, NEW_WORDS_PER_DAY, planDay, type DailyPlanInput } from './dailyPlan';
import { startOfLocalDay, startOfNextLocalDay, type QueueItem } from './queue';
import { listCardsFirstStudiedSince, listCardsWithProgress } from './studyQueueRepository';

export type TodayPlan = {
  /** What's left today, in study order (card ids). */
  queue: string[];
  /** Different words studied today (extra practice included). */
  done: number;
  /** Words left today: reviews and new words. */
  left: number;
  reviewsLeft: number;
  /** Every review due today, beyond the goal's daily time too (see DailyPlan.reviewsDue). */
  reviewsDue: number;
  /** Of those, reviews of the active goal's words (0 without one): told apart on screen. */
  goalReviewsLeft: number;
  newLeft: number;
  /** About how long the rest takes, at the learner's pace (minutes, rounded up). */
  minutes: number;
  /** Whether an active goal shapes the list. */
  goal: boolean;
};

function itemsOf(db: Db, language: LearningLanguage): QueueItem[] {
  return listCardsWithProgress(db, language, undefined).map(({ card, due, state }) => ({
    id: card.id,
    due,
    state,
    createdAt: card.createdAt,
  }));
}

/**
 * How many of today's due reviews an adaptive goal's time takes: in the list's order (most
 * overdue first), each costed and fitted exactly as the adaptive forecast does
 * (dueCardAnswers, fitInOrder), so the plan and the day agree. The rest wait, never dropped.
 */
function adaptiveReviewBudget(input: DailyPlanInput, answers: number, retention: number): number {
  const endOfToday = startOfNextLocalDay(input.now).getTime();
  const due = input.items
    .filter(
      (item) =>
        item.state !== 0 && !input.studiedToday.has(item.id) && item.due.getTime() < endOfToday,
    )
    .sort((a, b) => a.due.getTime() - b.due.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return fitInOrder(
    due.map((item) => ({ count: 1, each: dueCardAnswers(item, retention) })),
    answers,
  ).reduce((sum, n) => sum + n, 0);
}

export function getTodayPlan(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): TodayPlan {
  const items = itemsOf(db, language);
  const answersToday = listAnswersSince(db, language, startOfLocalDay(now));
  const studiedToday = new Set(answersToday.map((a) => a.cardId));
  const pace = learnerPace(db, language, now);

  // The goal first: completed once every word's memory is established (then today's list is
  // the library's reviews as usual), and an adaptive goal's day (once a day: today's new words).
  checkGoalCompletion(db, language, now);
  refreshAdaptiveDay(db, language, now);
  const progress = getGoalProgress(db, language, now);
  const active = goalShapesToday(progress);

  let input: DailyPlanInput;
  if (active) {
    const { goal, plan, counts } = progress;
    input = {
      items,
      now,
      studiedToday,
      newPool: new Set(goalCards(db, language, goal).map((row) => row.card.id)),
      newPerDay: plan.dailyNew,
      newStartedToday: counts.startedToday,
      early: new Set(getTopUpCardIds(db, language, now)),
    };
    if (goal.minutesPerDay !== null) {
      // The goal's minutes a day, less what today already took and the planned new words.
      const { newLeft } = planDay(input);
      const answersLeft =
        (goal.minutesPerDay * 60) / pace.secondsPerAnswer -
        answersToday.length -
        newLeft * pace.answersPerNewCard;
      input = {
        ...input,
        // Reviews first when the goal follows the forecast (as it was simulated).
        reviewBudget: followsForecast(goal)
          ? adaptiveReviewBudget(input, answersLeft, getDesiredRetention(db))
          : Math.floor(answersLeft),
      };
    }
  } else {
    input = {
      items,
      now,
      studiedToday,
      newPool: null,
      newPerDay: NEW_WORDS_PER_DAY,
      newStartedToday: listCardsFirstStudiedSince(db, language, startOfLocalDay(now)).size,
    };
  }

  const { queue, reviewsLeft, reviewsDue, goalReviewsLeft, newLeft } = planDay(input);
  const answers = reviewsLeft + newLeft * pace.answersPerNewCard;
  return {
    queue,
    done: studiedToday.size,
    left: queue.length,
    reviewsLeft,
    reviewsDue,
    goalReviewsLeft,
    newLeft,
    minutes: Math.ceil((answers * pace.secondsPerAnswer) / 60),
    goal: active,
  };
}

/** Extra practice once today's list is done (card ids): known words, weakest first. */
export function getExtraPractice(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): string[] {
  const studiedToday = new Set(
    listAnswersSince(db, language, startOfLocalDay(now)).map((a) => a.cardId),
  );
  return extraPractice(itemsOf(db, language), studiedToday);
}

/** The cards of a list of ids, in that order. */
function cardsIn(db: Db, language: LearningLanguage, ids: readonly string[]): Card[] {
  const byId = new Map(
    listCardsWithProgress(db, language, undefined).map((row) => [row.card.id, row.card]),
  );
  return ids.map((id) => byId.get(id)).filter((card): card is Card => card !== undefined);
}

/** Today's session: what's left on today's list, in study order. */
export function getTodayCards(db: Db, language: LearningLanguage, now: Date = new Date()): Card[] {
  return cardsIn(db, language, getTodayPlan(db, language, now).queue);
}

/** An extra practice session: known words not studied today, weakest first. */
export function getExtraPracticeCards(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): Card[] {
  return cardsIn(db, language, getExtraPractice(db, language, now));
}
