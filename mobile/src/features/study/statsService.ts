// Today's numbers (core layer): the streak and simple progress.
import type { LearningLanguage } from '@/db/schema';
import type { Db } from '@/db/types';
import { countAllCards } from '@/features/cards/cardService';

import { startOfLocalDay } from './queue';
import { countCardsAnsweredSince, countLearnedCards, listAnswerTimes } from './statsRepository';
import { currentStreak } from './streak';

// What is left today (reviews and new words) comes from today's list (dailyPlanService).
export type TodayStats = {
  /** Days in a row with at least one answer (alive until today is over). */
  streak: number;
  /** Whether today already has an answer (else the streak needs one today). */
  studiedToday: boolean;
  /** Different cards answered today, practice included. */
  cardsStudiedToday: number;
  /** Cards that reached the long-term Review stage, and all cards. */
  learned: number;
  total: number;
};

export function getTodayStats(
  db: Db,
  language: LearningLanguage,
  now: Date = new Date(),
): TodayStats {
  const cardsStudiedToday = countCardsAnsweredSince(db, language, startOfLocalDay(now));
  return {
    streak: currentStreak(listAnswerTimes(db, language), now),
    studiedToday: cardsStudiedToday > 0,
    cardsStudiedToday,
    learned: countLearnedCards(db, language),
    total: countAllCards(db, language),
  };
}
